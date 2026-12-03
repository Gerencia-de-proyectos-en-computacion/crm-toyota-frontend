<script setup lang="ts">
import CustomerTypeFilter from '@/components/CustomerTypeFilter.vue'
import type { CustomerType, DraftCartLine } from '@/types/crm'
import { matchesCustomerType } from '@/utils/customers'
import { resolvePartImage } from '@/utils/partImages'
import { computed, nextTick, onMounted, ref } from 'vue'
import { onClickOutside } from '@vueuse/core'
import axios from 'axios'
import type {
  MaintenanceKit,
  PartItem,
  QuoteResponse,
  StockConflictDetail,
  VehicleItem,
} from '@/types/crm'
import { api, extractErrorMessage } from '@/services/api'
import { useAuthStore } from '@/stores/auth'
import { useQuoteDraftStore } from '@/stores/quoteDraft'
import { useWorkshopConfigStore } from '@/stores/workshopConfig'
import { useToastStore } from '@/stores/toast'
import CustomerVehicleQuickModal from '@/components/CustomerVehicleQuickModal.vue'
import StockConflictModal from '@/components/StockConflictModal.vue'

const auth = useAuthStore()
const draft = useQuoteDraftStore()
const workshopConfig = useWorkshopConfigStore()
const toast = useToastStore()

const vehicles = ref<VehicleItem[]>([])
const plateQuery = ref('')
const customerType = ref<CustomerType>('ALL')
const customerPickerOpen = ref(false)
const customerPickerRoot = ref<HTMLElement | null>(null)
const plateInputRef = ref<HTMLInputElement | null>(null)
const skipNextFocusOpen = ref(false)
const showNewCustomerModal = ref(false)

onClickOutside(customerPickerRoot, () => {
  customerPickerOpen.value = false
})

function handlePlateInputFocus() {
  if (skipNextFocusOpen.value) {
    skipNextFocusOpen.value = false
    return
  }
  customerPickerOpen.value = true
}

function handlePickerFocusOut(ev: FocusEvent) {
  const next = ev.relatedTarget as Node | null
  if (next && customerPickerRoot.value && !customerPickerRoot.value.contains(next)) {
    customerPickerOpen.value = false
  }
}

function closePickerWithEsc() {
  if (!customerPickerOpen.value) return
  customerPickerOpen.value = false
  if (document.activeElement !== plateInputRef.value) {
    skipNextFocusOpen.value = true
    plateInputRef.value?.focus()
  }
}

async function focusFirstVehicleOption() {
  customerPickerOpen.value = true
  await nextTick()
  const firstBtn = customerPickerRoot.value?.querySelector<HTMLButtonElement>('button[data-vehicle-option]')
  firstBtn?.focus()
}

const parts = ref<PartItem[]>([])
const catalogQuery = ref('')
const activeCategory = ref('Todos')
const categories = ['Todos', 'Filtros', 'Frenos', 'Aceites', 'Encendido', 'Embrague']
const previewPart = ref<PartItem | null>(null)

function getPartImage(part: PartItem) {
  return resolvePartImage(part)
}

function getCartItemImage(item: DraftCartLine) {
  const matched = item.partId !== null ? parts.value.find((p) => p.id === item.partId) : undefined
  if (matched) return resolvePartImage(matched)
  return resolvePartImage({
    sku: item.code,
    description: item.description,
  })
}

function handlePartImageError(ev: Event) {
  const img = ev.target as HTMLImageElement | null
  if (img && !img.src.endsWith('/images/parts/repuesto-generico.svg')) {
    img.src = '/images/parts/repuesto-generico.svg'
  }
}

function openPartPreview(part: PartItem) {
  previewPart.value = part
}

function closePartPreview() {
  previewPart.value = null
}

function addPreviewPartAndClose() {
  if (!previewPart.value) return
  draft.addPart(previewPart.value)
  closePartPreview()
}

const saving = ref(false)
const conflictModalOpen = ref(false)
const conflictQuoteId = ref<number | null>(null)
const conflictQuoteNumber = ref('')
const conflicts = ref<StockConflictDetail[]>([])

type PendingQuoteAction = 'approve' | 'pending' | 'pdf' | 'whatsapp'
const manualLaborInputRef = ref<HTMLInputElement | null>(null)
const zeroLaborModalOpen = ref(false)
const pendingZeroLaborAction = ref<PendingQuoteAction | null>(null)

function isAnonymousVehicle(v?: VehicleItem | null): boolean {
  return Boolean(v && (v.licensePlate.toUpperCase().startsWith('ANON-') || v.customerDocumentNumber.startsWith('0000')))
}

const anonymousVehicle = computed(() => vehicles.value.find((v) => isAnonymousVehicle(v)) ?? null)
const isAnonymousMode = computed(() => isAnonymousVehicle(draft.selectedVehicle))

const filteredVehicles = computed(() => {
  const q = plateQuery.value.trim().toLowerCase()
  const qCompact = q.replace(/-/g, '')
  const eligible = vehicles.value.filter(
    (v) =>
      !isAnonymousVehicle(v) &&
      matchesCustomerType(customerType.value, v.customerDocumentType, v.customerDocumentNumber),
  )
  if (!q) return eligible
  return eligible.filter(
    (v) =>
      v.licensePlate.toLowerCase().includes(q) ||
      v.licensePlate.replace(/-/g, '').toLowerCase().includes(qCompact) ||
      v.customerDocumentNumber.toLowerCase().includes(q) ||
      v.customerName.toLowerCase().includes(q) ||
      v.model.toLowerCase().includes(q),
  )
})

const filteredParts = computed(() => {
  const q = catalogQuery.value.trim().toLowerCase()
  return parts.value.filter((p) => {
    const catOk = activeCategory.value === 'Todos' || p.category === activeCategory.value
    const textOk =
      !q ||
      p.sku.toLowerCase().includes(q) ||
      p.oemReferenceCode.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      p.brand.toLowerCase().includes(q)
    return catOk && textOk
  })
})

async function loadInitialPosData() {
  try {
    const initialVehicle = draft.selectedVehicle
    const initialVehicleId = initialVehicle && !isAnonymousVehicle(initialVehicle) ? initialVehicle.id : null
    const [vehRes, allKits, initialPartsRes] = await Promise.all([
      api.get<VehicleItem[]>('/api/v1/vehicles'),
      api.get<MaintenanceKit[]>('/api/v1/maintenance-kits'),
      api.get<PartItem[]>('/api/v1/parts', initialVehicleId ? { params: { vehicleId: initialVehicleId } } : undefined),
    ])
    vehicles.value = vehRes.data

    if (draft.selectedVehicle) {
      const refreshed = vehicles.value.find(v => v.id === draft.selectedVehicle?.id)
      if (refreshed) {
        draft.selectedVehicle = refreshed
      } else {
        draft.selectedVehicle = null
      }
    }

    if (draft.editingQuoteId !== null) {
      try {
        const { data: existingQuote } = await api.get<QuoteResponse>(`/api/v1/quotes/${draft.editingQuoteId}`)
        if (existingQuote.status !== 'PENDIENTE') {
          draft.clearDraft()
        }
      } catch (err) {
        if (axios.isAxiosError(err) && err.response?.status === 404) {
          draft.clearDraft()
        }
      }
    }

    const currentVehicleId =
      draft.selectedVehicle && !isAnonymousVehicle(draft.selectedVehicle) ? draft.selectedVehicle.id : null
    if (currentVehicleId === initialVehicleId) {
      parts.value = initialPartsRes.data
    } else {
      await fetchCompatibleParts()
    }
    draft.configureCatalog(parts.value, allKits.data)
  } catch (err) {
    toast.show(extractErrorMessage(err, 'Error cargando catálogo en mostrador'), 'error')
  }
}

async function fetchCompatibleParts() {
  const params: Record<string, string | number> = {}
  if (draft.selectedVehicle?.id && !isAnonymousVehicle(draft.selectedVehicle)) {
    params.vehicleId = draft.selectedVehicle.id
  }
  const { data } = await api.get<PartItem[]>('/api/v1/parts', { params })
  parts.value = data
}

async function activateAnonymousSale() {
  if (!anonymousVehicle.value) {
    toast.show('No se encontró el perfil de Venta Anónima en el servidor.', 'error')
    return
  }
  draft.setVehicle(anonymousVehicle.value)
  plateQuery.value = ''
  customerPickerOpen.value = false
  await fetchCompatibleParts()
  toast.show('Modo Venta Anónima activado (sin datos personales)', 'info')
}

async function clearSelectedVehicle() {
  draft.selectedVehicle = null
  draft.mileageAtQuote = 0
  await fetchCompatibleParts()
  await nextTick()
  plateInputRef.value?.focus()
}

async function selectVehicle(v: VehicleItem) {
  draft.setVehicle(v)
  plateQuery.value = ''
  customerPickerOpen.value = false
  await fetchCompatibleParts()
}

async function onVehicleCreated(v: VehicleItem) {
  vehicles.value.unshift(v)
  await selectVehicle(v)
}

function showEquivalentsInTable(oemRef: string) {
  activeCategory.value = 'Todos'
  catalogQuery.value = oemRef
  toast.show(`Mostrando equivalentes compatibles OEM ${oemRef}`, 'info')
}

function applySuggestedKit() {
  const kit = draft.selectedVehicle?.suggestedPreventiveKit
  if (!kit) return
  draft.loadPreventiveKit(kit)
  toast.show(`${kit.name} cargado en la proforma`)
}

function preventNegativeLaborKey(ev: KeyboardEvent) {
  if (ev.key === '-' || ev.key === '+' || ev.key === 'e' || ev.key === 'E') {
    ev.preventDefault()
  }
}

function handleManualLaborInput(ev: Event) {
  const target = ev.target as HTMLInputElement
  const rawStr = target.value.trim()
  if (rawStr === '') {
    draft.setManualLaborAmount(0)
    return
  }
  const parsed = Number(rawStr)
  if (!Number.isFinite(parsed) || parsed < 0) {
    draft.setManualLaborAmount(0)
    target.value = '0'
    toast.show('La mano de obra puede ser S/ 0.00, pero nunca negativa.', 'error')
    return
  }
  draft.setManualLaborAmount(parsed)
}

function handleManualLaborBlur(ev: Event) {
  const target = ev.target as HTMLInputElement
  const parsed = Number(target.value)
  if (!Number.isFinite(parsed) || parsed < 0) {
    draft.setManualLaborAmount(0)
    target.value = '0'
  } else {
    draft.setManualLaborAmount(parsed)
    target.value = String(draft.manualLaborAmount)
  }
}

function handleDiscountInput(ev: Event) {
  const target = ev.target as HTMLInputElement
  draft.setCappedDiscount(Number(target.value), auth.maxDiscountPercent)
}

function shouldWarnZeroLabor(): boolean {
  const hasLegacyLaborLine = draft.items.some((i) => i.itemType === 'LABOR')
  return !hasLegacyLaborLine && draft.manualLaborAmount <= 0
}

function requestActionWithZeroLaborGuard(action: PendingQuoteAction) {
  if (shouldWarnZeroLabor()) {
    pendingZeroLaborAction.value = action
    zeroLaborModalOpen.value = true
    return
  }
  void executeQuoteAction(action)
}

async function executeQuoteAction(action: PendingQuoteAction) {
  if (action === 'approve') {
    await saveAndApproveSale()
  } else if (action === 'pending') {
    await saveQuoteAsPending()
  } else if (action === 'pdf') {
    await downloadPdfOrPrintFallback()
  } else if (action === 'whatsapp') {
    await sendViaWhatsApp()
  }
}

function cancelZeroLaborAndFocusInput() {
  zeroLaborModalOpen.value = false
  pendingZeroLaborAction.value = null
  void nextTick(() => {
    manualLaborInputRef.value?.focus()
    manualLaborInputRef.value?.select()
  })
}

async function confirmContinueWithZeroLabor() {
  const action = pendingZeroLaborAction.value
  zeroLaborModalOpen.value = false
  pendingZeroLaborAction.value = null
  if (action) {
    await executeQuoteAction(action)
  }
}

function buildUpsertPayload() {
  if (!draft.selectedVehicle) {
    throw new Error('Seleccione primero un cliente y vehículo Toyota.')
  }
  if (!Number.isFinite(draft.manualLaborAmount) || draft.manualLaborAmount < 0) {
    throw new Error('El monto de mano de obra no puede ser negativo.')
  }
  const explicitItems = draft.items.filter(i => !i.automaticLabor)
  if (explicitItems.length === 0) {
    throw new Error('Agregue al menos un repuesto a la proforma.')
  }
  return {
    customerId: draft.selectedVehicle.customerId,
    vehicleId: draft.selectedVehicle.id,
    mileageAtQuote: draft.mileageAtQuote || draft.selectedVehicle.currentMileageKm,
    discountPercent: draft.discountPercent,
    notes: draft.notes || null,
    items: explicitItems.map((i) => ({
      itemType: i.itemType,
      partId: i.partId,
      laborRateId: i.laborRateId,
      quantity: i.quantity,
    })),
    excludedAutoLaborRateIds: [],
    manualLaborAmount: Math.max(0, draft.manualLaborAmount),
  }
}

async function saveQuoteAsPending(): Promise<QuoteResponse | null> {
  try {
    const payload = buildUpsertPayload()
    saving.value = true
    let res
    if (draft.editingQuoteId) {
      try {
        res = await api.put<QuoteResponse>(`/api/v1/quotes/${draft.editingQuoteId}`, payload)
      } catch (err) {
        if (axios.isAxiosError(err) && err.response?.status === 404) {
          draft.editingQuoteId = null
          draft.editingQuoteNumber = null
          res = await api.post<QuoteResponse>('/api/v1/quotes', payload)
        } else {
          throw err
        }
      }
    } else {
      res = await api.post<QuoteResponse>('/api/v1/quotes', payload)
    }

    if (draft.selectedVehicle) draft.loadExistingQuoteForEdit(res.data, draft.selectedVehicle)
    toast.show(`Proforma ${res.data.quoteNumber} guardada como PENDIENTE`)
    return res.data
  } catch (err) {
    const msg = err instanceof Error && !(axios.isAxiosError(err)) ? err.message : extractErrorMessage(err)
    toast.show(msg, 'error')
    return null
  } finally {
    saving.value = false
  }
}

async function saveAndApproveSale() {
  const saved = await saveQuoteAsPending()
  if (!saved) return
  saving.value = true
  try {
    const approved = await api.post<QuoteResponse>(`/api/v1/quotes/${saved.id}/approve`)
    toast.show(`Venta ${approved.data.quoteNumber} APROBADA • Stock descontado atómicamente`)
    draft.clearDraft()
    await fetchCompatibleParts()
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.status === 409) {
      const body = err.response.data as { quoteNumber?: string; conflicts?: StockConflictDetail[] }
      if (body.conflicts && body.conflicts.length > 0) {
        conflictQuoteId.value = saved.id
        conflictQuoteNumber.value = body.quoteNumber || saved.quoteNumber
        conflicts.value = body.conflicts
        conflictModalOpen.value = true
        return
      }
    }
    toast.show(extractErrorMessage(err, 'No se pudo aprobar la venta'), 'error')
  } finally {
    saving.value = false
  }
}

async function handleSubstituteAndApprove(missingPartId: number, replacementPartId: number) {
  if (!conflictQuoteId.value) return
  saving.value = true
  try {
    const { data } = await api.post<QuoteResponse>(
      `/api/v1/quotes/${conflictQuoteId.value}/substitute-part`,
      {
        missingPartId,
        replacementPartId,
        autoApproveAfterSubstitute: true,
      },
    )
    conflictModalOpen.value = false
    draft.clearDraft()
    await fetchCompatibleParts()
    toast.show(`Equivalente sustituido y proforma ${data.quoteNumber} APROBADA`)
  } catch (err) {
    toast.show(extractErrorMessage(err, 'No se pudo completar la sustitución'), 'error')
  } finally {
    saving.value = false
  }
}

async function handleForceApproveWithoutStock() {
  if (!conflictQuoteId.value) return
  saving.value = true
  try {
    const { data } = await api.post<QuoteResponse>(
      `/api/v1/quotes/${conflictQuoteId.value}/approve`,
      null,
      { params: { allowWithoutStock: true } },
    )
    conflictModalOpen.value = false
    draft.clearDraft()
    await fetchCompatibleParts()
    toast.show(`Venta ${data.quoteNumber} APROBADA (sin stock registrado en almacén)`, 'info')
  } catch (err) {
    toast.show(extractErrorMessage(err, 'No se pudo aprobar la venta sin stock'), 'error')
  } finally {
    saving.value = false
  }
}

async function downloadPdfOrPrintFallback() {
  const saved = await saveQuoteAsPending()
  if (!saved) return
  try {
    const res = await api.get<Blob>(`/api/v1/quotes/${saved.id}/pdf`, { responseType: 'blob' })
    const url = URL.createObjectURL(res.data)
    const link = document.createElement('a')
    link.href = url
    link.download = `${saved.quoteNumber}.pdf`
    link.click()
    URL.revokeObjectURL(url)
    toast.show(`PDF ${saved.quoteNumber} generado (< 3s)`)
  } catch {
    toast.show('Activando impresión directa de respaldo (@media print)...', 'info')
    window.print()
  }
}

async function sendViaWhatsApp() {
  if (isAnonymousMode.value) {
    toast.show('En Venta Anónima no hay celular registrado. Usa "Descargar PDF".', 'info')
    return
  }
  const saved = await saveQuoteAsPending()
  if (!saved) return
  window.open(saved.whatsappUrl, '_blank', 'noopener,noreferrer')
}

onMounted(() => {
  loadInitialPosData()
})
</script>

<template>
  <!-- Main 2-Column Split View (62% Left / 38% Right — Responsive full-height on desktop & 1366x768 Zero Horizontal Scroll) -->
  <main
    class="p-gutter-md grid grid-cols-1 lg:grid-cols-[minmax(0,62fr)_minmax(0,38fr)] gap-gutter-md items-stretch lg:h-[calc(100dvh-3rem)] lg:min-h-[620px]"
  >
    <!-- LEFT COLUMN (62%): Step 1 + Step 2 -->
    <div class="no-print min-w-0 flex flex-col gap-gutter-md lg:h-full lg:min-h-0">
      <!-- STEP 1: Customer & Toyota Vehicle -->
      <section
        class="shrink-0 bg-light-surface-container-lowest border border-light-outline-variant rounded p-gutter-md flex flex-col gap-gutter-sm"
      >
        <div class="flex items-center justify-between gap-gutter-sm flex-wrap">
          <div class="flex items-center gap-gutter-sm">
            <span
              class="inline-flex items-center justify-center w-5 h-5 rounded-xs bg-light-primary text-light-on-primary font-label text-label-sm"
            >
              1
            </span>
            <h2 class="font-title text-title-sm text-light-on-surface">Cliente y Vehículo Toyota</h2>
          </div>

          <div class="flex items-center gap-gutter-sm flex-1 max-w-xl justify-end relative">
            <search
              ref="customerPickerRoot"
              class="flex items-center gap-gutter-sm flex-1 min-w-0 justify-end"
              @focusout="handlePickerFocusOut"
              @keydown.esc="closePickerWithEsc"
            >
              <CustomerTypeFilter v-model="customerType" @update:model-value="customerPickerOpen = true" />
              <div class="relative flex-1 max-w-sm">
                <label for="pos-plate-search" class="sr-only">Buscar vehículo por placa o DNI/RUC</label>
                <span
                  aria-hidden="true"
                  class="material-symbols-outlined text-[16px] text-light-on-surface-variant absolute left-2.5 top-2 pointer-events-none"
                >
                  search
                </span>
                <input
                  id="pos-plate-search"
                  ref="plateInputRef"
                  v-model="plateQuery"
                  type="search"
                  :aria-expanded="customerPickerOpen"
                  aria-controls="pos-vehicle-results"
                  autocorrect="off"
                  autocapitalize="none"
                  spellcheck="false"
                  placeholder="Buscar Placa (ABC123) o DNI/RUC..."
                  class="w-full h-8 pl-8 pr-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-md focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                  @focus="handlePlateInputFocus"
                  @input="customerPickerOpen = true"
                  @keydown.down.prevent="focusFirstVehicleOption"
                />
                <!-- Instant Dropdown Results -->
                <div
                  v-if="customerPickerOpen"
                  id="pos-vehicle-results"
                  data-testid="pos-vehicle-dropdown"
                  class="absolute left-0 right-0 top-9 z-30 bg-light-surface-container-lowest border border-light-outline-variant rounded-sm shadow-lg max-h-48 overflow-y-auto"
                >
                  <button
                    v-for="v in filteredVehicles"
                    :key="v.id"
                    type="button"
                    data-vehicle-option
                    class="w-full px-3 py-1.5 text-left hover:bg-light-surface-container-low flex items-center justify-between border-b border-light-outline-variant last:border-b-0"
                    @click="selectVehicle(v)"
                  >
                    <span class="font-mono text-mono-md font-semibold">{{ v.licensePlate }}</span>
                    <span class="font-body text-body-sm text-light-on-surface-variant truncate ml-2">
                      Toyota {{ v.model }} {{ v.manufactureYear }} • {{ v.customerName }}
                    </span>
                  </button>
                  <div
                    v-if="filteredVehicles.length === 0"
                    class="px-3 py-2 font-body text-body-sm text-light-on-surface-variant"
                  >
                    Sin coincidencias. Use "+ Nuevo Cliente/Auto".
                  </div>
                </div>
              </div>
            </search>

            <button
              type="button"
              data-testid="pos-anonymous-btn"
              :disabled="!anonymousVehicle"
              class="inline-flex items-center gap-1 h-8 px-gutter-sm rounded-sm border font-label text-label-md shrink-0 transition-colors disabled:opacity-50"
              :class="
                isAnonymousMode
                  ? 'bg-light-secondary text-light-on-secondary border-light-secondary'
                  : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low'
              "
              title="Cotizar o vender sin registrar datos personales del cliente"
              @click="activateAnonymousSale"
            >
              <span class="material-symbols-outlined text-[16px]">person_off</span>
              <span>Anónimo</span>
            </button>

            <button
              type="button"
              class="inline-flex items-center gap-1 h-8 px-gutter-md rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md hover:bg-light-surface-container-low shrink-0"
              @click="showNewCustomerModal = true"
            >
              <span class="material-symbols-outlined text-[16px]">person_add</span>
              <span>+ Nuevo Cliente/Auto</span>
            </button>
          </div>
        </div>

        <!-- Empty Guided State (No Client Selected Yet) -->
        <div
          v-if="!draft.selectedVehicle"
          data-testid="pos-empty-customer-state"
          class="flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-xs rounded-sm bg-light-surface-container-low border border-dashed border-light-outline-variant flex-wrap"
        >
          <div class="flex items-center gap-2 text-light-on-surface-variant font-body text-body-sm">
            <span class="material-symbols-outlined text-[18px] text-light-primary">info</span>
            <span>
              Sin cliente seleccionado. Busca por <strong>placa (ej. ABC123)</strong> o <strong>DNI/RUC</strong>,
              registra uno nuevo o usa <strong>Anónimo</strong> si el cliente prefiere no dar datos.
            </span>
          </div>
        </div>

        <!-- Anonymous Sale Strip -->
        <div
          v-else-if="isAnonymousMode"
          data-testid="pos-anonymous-strip"
          class="flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-xs rounded-sm bg-light-secondary-container border border-light-outline-variant flex-wrap"
        >
          <div class="flex items-center gap-gutter-sm">
            <span
              class="px-2 py-0.5 rounded-xs bg-light-secondary text-light-on-secondary font-mono text-mono-md tracking-wide"
            >
              ANON-000
            </span>
            <span class="font-title text-title-sm text-light-on-secondary-container">
              Venta Anónima en Mostrador
            </span>
            <span class="font-body text-body-sm text-light-on-surface-variant">
              • Sin datos personales ni vehículo registrado
            </span>
          </div>
          <button
            type="button"
            class="h-7 px-2.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container"
            @click="clearSelectedVehicle"
          >
            Cambiar cliente
          </button>
        </div>

        <!-- Selected Vehicle Summary Strip -->
        <div
          v-else
          class="flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-xs rounded-sm bg-light-surface-container-low border border-light-outline-variant flex-wrap"
        >
          <div class="flex items-center gap-gutter-sm min-w-0">
            <span
              class="px-2 py-0.5 rounded-xs bg-light-on-surface text-light-surface-bright font-mono text-mono-md tracking-wide shrink-0"
            >
              {{ draft.selectedVehicle.licensePlate }}
            </span>
            <span class="font-title text-title-sm text-light-on-surface truncate">
              Toyota {{ draft.selectedVehicle.model }} {{ draft.selectedVehicle.trimVersion }} •
              {{ draft.selectedVehicle.manufactureYear }}
            </span>
            <label class="inline-flex items-center gap-1 font-mono text-mono-sm text-light-on-surface-variant">
              <span>• Km:</span>
              <input
                v-model.number="draft.mileageAtQuote"
                type="number"
                min="0"
                class="w-24 h-6 px-1.5 rounded-xs border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm"
              />
            </label>
          </div>

          <div class="flex items-center gap-gutter-md text-light-on-surface-variant shrink-0">
            <span class="font-body text-body-sm">
              Titular:
              <strong class="font-semibold text-light-on-surface">
                {{ draft.selectedVehicle.customerName }}
              </strong>
              ({{ draft.selectedVehicle.customerDocumentType }} {{ draft.selectedVehicle.customerDocumentNumber }})
            </span>
          </div>
        </div>

        <!-- Smart Preventive Kit Highlight Banner (EXT01) -->
        <div
          v-if="draft.selectedVehicle?.suggestedPreventiveKit"
          class="flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-xs rounded-sm bg-info-container border border-light-outline-variant"
        >
          <div class="flex items-center gap-gutter-sm min-w-0">
            <span class="material-symbols-outlined text-[18px] text-info shrink-0">auto_awesome</span>
            <p class="font-body text-body-md text-on-info-container truncate">
              Sugerencia Preventiva:
              <strong>{{ draft.selectedVehicle.suggestedPreventiveKit.name }}</strong>
              (S/ {{ draft.selectedVehicle.suggestedPreventiveKit.estimatedKitTotalIgv.toFixed(2) }} inc. IGV)
            </p>
          </div>
          <button
            type="button"
            class="inline-flex items-center gap-1 h-7 px-gutter-md rounded-sm bg-info text-on-info font-label text-label-md hover:opacity-90 shrink-0"
            @click="applySuggestedKit"
          >
            <span class="material-symbols-outlined text-[15px]">playlist_add</span>
            <span>Cargar Kit</span>
          </button>
        </div>
      </section>

      <!-- STEP 2: Compatible Parts Catalog -->
      <section
        class="bg-light-surface-container-lowest border border-light-outline-variant rounded flex flex-col overflow-hidden lg:flex-1 lg:min-h-0"
      >
        <div
          class="shrink-0 px-gutter-md py-gutter-sm border-b border-light-outline-variant flex items-center justify-between gap-gutter-md flex-wrap"
        >
          <div class="flex items-center gap-gutter-sm">
            <span
              class="inline-flex items-center justify-center w-5 h-5 rounded-xs bg-light-primary text-light-on-primary font-label text-label-sm"
            >
              2
            </span>
            <h2 class="font-title text-title-sm text-light-on-surface">
              {{
                draft.selectedVehicle && !isAnonymousMode
                  ? `Repuestos Compatibles (${filteredParts.length})`
                  : `Catálogo General de Repuestos (${filteredParts.length})`
              }}
            </h2>
          </div>

          <span class="font-body text-body-sm text-light-on-surface-variant">
            Precios en Soles (S/) inc. IGV 18%
          </span>
        </div>

        <!-- PARTS CATALOG -->
        <div class="flex flex-col flex-1 min-h-0">
          <div
            class="shrink-0 px-gutter-md py-gutter-sm bg-light-surface-container-low border-b border-light-outline-variant flex items-center justify-between gap-gutter-sm flex-wrap"
          >
            <div class="relative flex-1 min-w-[200px] max-w-xs">
              <span
                class="material-symbols-outlined text-[16px] text-light-on-surface-variant absolute left-2.5 top-2 pointer-events-none"
              >
                qr_code_scanner
              </span>
              <input
                v-model="catalogQuery"
                type="search"
                placeholder="Buscar OEM, SKU o repuesto..."
                class="w-full h-8 pl-8 pr-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-md focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
            </div>

            <div class="flex items-center gap-gutter-xs flex-wrap">
              <button
                v-for="cat in categories"
                :key="cat"
                type="button"
                class="px-2.5 py-1 rounded-full font-label text-label-sm transition-colors"
                :class="
                  activeCategory === cat
                    ? 'bg-light-secondary text-light-on-secondary'
                    : 'bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container'
                "
                @click="activeCategory = cat"
              >
                {{ cat }}
              </button>
            </div>
          </div>

          <div class="pos-scroll overflow-y-auto max-h-[370px] lg:max-h-none lg:flex-1 lg:min-h-[260px]">
            <table class="w-full border-collapse text-left">
              <thead class="sticky top-0 z-10 bg-light-surface-container-low border-b border-light-outline-variant">
                <tr>
                  <th class="px-gutter-sm py-2 font-label text-label-sm text-light-on-surface-variant uppercase">
                    SKU / OEM Ref
                  </th>
                  <th class="px-gutter-sm py-2 font-label text-label-sm text-light-on-surface-variant uppercase">
                    Repuesto & Marca
                  </th>
                  <th class="px-gutter-sm py-2 font-label text-label-sm text-light-on-surface-variant uppercase">
                    Stock
                  </th>
                  <th
                    class="px-gutter-sm py-2 font-label text-label-sm text-light-on-surface-variant uppercase text-right"
                  >
                    Precio (S/)
                  </th>
                  <th
                    class="px-gutter-sm py-2 font-label text-label-sm text-light-on-surface-variant uppercase text-right"
                  >
                    Acción
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-light-outline-variant">
                <tr
                  v-for="part in filteredParts"
                  :key="part.id"
                  class="hover:bg-light-surface-container-low transition-colors"
                >
                  <td class="px-gutter-sm py-2 align-middle">
                    <div class="font-mono text-mono-md text-light-on-surface">{{ part.sku }}</div>
                    <div class="font-mono text-mono-sm text-light-on-surface-variant">
                      OEM: {{ part.oemReferenceCode }}
                    </div>
                  </td>
                  <td class="px-gutter-sm py-2 align-middle">
                    <div class="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        data-testid="part-image-thumb"
                        :aria-label="`Ver imagen de ${part.name}`"
                        :title="`Ampliar imagen de ${part.name}`"
                        class="w-11 h-11 rounded-sm border border-light-outline-variant bg-light-surface-container-low p-0.5 shrink-0 overflow-hidden hover:border-light-primary focus:outline-none focus:ring-2 focus:ring-light-primary transition-colors cursor-zoom-in"
                        @click="openPartPreview(part)"
                      >
                        <img
                          :src="getPartImage(part).src"
                          :alt="getPartImage(part).alt"
                          loading="lazy"
                          decoding="async"
                          class="w-full h-full object-contain"
                          @error="handlePartImageError"
                        />
                      </button>
                      <div class="min-w-0">
                        <div class="font-title text-title-sm text-light-on-surface">{{ part.name }}</div>
                        <span
                          class="inline-flex items-center mt-0.5 px-1.5 py-0.5 rounded-xs font-label text-label-sm uppercase"
                          :class="
                            part.brand === 'TOYOTA_OEM'
                              ? 'bg-light-primary-container text-light-on-primary-container'
                              : 'bg-light-secondary-container text-light-on-secondary-container'
                          "
                        >
                          {{ part.brand.replace('_', ' ') }}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td class="px-gutter-sm py-2 align-middle">
                    <div class="flex flex-col items-start gap-1">
                      <span
                        class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-label text-label-sm"
                        :class="{
                          'bg-success-container text-on-success-container': part.alertLevel === 'NORMAL',
                          'bg-warning-container text-on-warning-container': part.alertLevel === 'ALERTA',
                          'bg-light-error-container text-light-on-error-container': part.alertLevel === 'CRITICO',
                        }"
                      >
                        <span
                          class="w-1.5 h-1.5 rounded-full"
                          :class="{
                            'bg-success': part.alertLevel === 'NORMAL',
                            'bg-warning': part.alertLevel === 'ALERTA',
                            'bg-light-error': part.alertLevel === 'CRITICO',
                          }"
                        ></span>
                        {{
                          part.currentStock === 0
                            ? 'Agotado (0)'
                            : `${part.alertLevel} (${part.currentStock})`
                        }}
                      </span>

                      <button
                        v-if="part.currentStock === 0 && part.availableEquivalents.length > 0"
                        type="button"
                        class="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border border-light-primary text-light-primary bg-light-surface-container-lowest font-label text-label-sm hover:bg-light-primary-container"
                        @click="showEquivalentsInTable(part.oemReferenceCode)"
                      >
                        Ver {{ part.availableEquivalents.length }} Equivalente(s)
                      </button>
                    </div>
                  </td>
                  <td class="px-gutter-sm py-2 align-middle text-right">
                    <div class="font-mono text-mono-md tabular-nums text-light-on-surface">
                      S/ {{ part.salePriceIgv.toFixed(2) }}
                    </div>
                    <div class="font-body text-body-sm text-light-on-surface-variant">(inc. IGV)</div>
                  </td>
                  <td class="px-gutter-sm py-2 align-middle text-right">
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 h-7 px-2.5 rounded-sm font-label text-label-sm transition-colors"
                      :class="
                        part.currentStock > 0
                          ? 'bg-light-primary text-light-on-primary hover:opacity-90'
                          : 'bg-light-surface-container text-light-on-surface-variant hover:bg-light-primary-container hover:text-light-on-primary-container'
                      "
                      :title="
                        part.currentStock === 0
                          ? 'Agregar a proforma pendiente (requerirá stock o equivalente al aprobar)'
                          : 'Agregar a la proforma'
                      "
                      @click="draft.addPart(part)"
                    >
                      {{ part.currentStock > 0 ? '+ Agregar' : '+ Cotizar s/stock' }}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>

    <!-- RIGHT COLUMN (38%): Step 3 Viewport-Height Live Quote Ticket + @media print support -->
    <aside
      class="print-ticket bg-light-surface-container-lowest border border-light-outline-variant rounded flex flex-col lg:h-full lg:min-h-0 overflow-hidden"
    >
      <!-- Print-only Header -->
      <div class="hidden print-only p-4 border-b border-light-outline-variant">
        <h1 class="font-headline text-headline-lg">{{ workshopConfig.settings.businessName }}</h1>
        <p class="font-body text-body-sm">
          RUC: {{ workshopConfig.settings.ruc }} • {{ workshopConfig.settings.address }} • Tel:
          {{ workshopConfig.settings.phone }}
        </p>
        <p v-if="draft.selectedVehicle" class="font-mono text-mono-sm mt-1">
          Cliente: {{ draft.selectedVehicle.customerName }} ({{ draft.selectedVehicle.customerDocumentNumber }}) |
          Vehículo: Toyota {{ draft.selectedVehicle.model }} ({{ draft.selectedVehicle.licensePlate }})
        </p>
      </div>

      <!-- Ticket Header -->
      <header
        class="px-gutter-md py-gutter-sm border-b border-light-outline-variant bg-light-surface-container-low flex items-center justify-between gap-gutter-sm shrink-0"
      >
        <div class="flex items-center gap-gutter-sm min-w-0">
          <span
            class="no-print inline-flex items-center justify-center w-5 h-5 rounded-xs bg-light-primary text-light-on-primary font-label text-label-sm shrink-0"
          >
            3
          </span>
          <div class="min-w-0">
            <h2 class="font-title text-title-sm text-light-on-surface truncate">
              {{ draft.editingQuoteNumber ? `Proforma ${draft.editingQuoteNumber}` : 'Nueva Proforma Comercial' }}
            </h2>
            <p class="font-body text-body-sm text-light-on-surface-variant">
              Vigencia: {{ workshopConfig.settings.quoteValidityDays }} días • {{ draft.totalUnitsCount }} u.
            </p>
          </div>
        </div>

        <div class="no-print flex items-center gap-1.5 shrink-0">
          <span
            class="px-2 py-0.5 rounded-full bg-light-primary-container text-light-on-primary-container font-label text-label-sm"
          >
            {{ draft.editingQuoteId ? 'Editando' : 'En Borrador' }}
          </span>
          <button
            v-if="draft.items.length > 0 || draft.editingQuoteId"
            type="button"
            title="Limpiar ticket"
            class="w-6 h-6 rounded-xs border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container inline-flex items-center justify-center"
            @click="draft.clearDraft()"
          >
            <span class="material-symbols-outlined text-[14px]">restart_alt</span>
          </button>
        </div>
      </header>

      <!-- Scrollable Compact Item List -->
      <div class="flex-1 min-h-0 pos-scroll overflow-y-auto divide-y divide-light-outline-variant px-gutter-md">
        <div
          v-if="draft.items.length === 0"
          class="py-10 text-center font-body text-body-md text-light-on-surface-variant"
        >
          No hay ítems en la proforma. Selecciona repuestos compatibles o un Kit sugerido.
        </div>

        <div
          v-for="(item, idx) in draft.items"
          :key="`${item.itemType}-${item.code}`"
          class="py-2 flex items-center justify-between gap-gutter-sm"
        >
          <div class="min-w-0 flex-1 flex items-center gap-2">
            <img
              v-if="item.itemType === 'PART'"
              data-testid="quote-item-image"
              :src="getCartItemImage(item).src"
              :alt="getCartItemImage(item).alt"
              loading="lazy"
              decoding="async"
              class="no-print w-8 h-8 rounded-xs border border-light-outline-variant bg-light-surface-container-low p-0.5 object-contain shrink-0"
              @error="handlePartImageError"
            />
            <div class="min-w-0 flex-1">
              <div class="font-title text-title-sm text-light-on-surface truncate">{{ item.description }}</div>
              <div class="flex items-center gap-2 font-mono text-mono-sm text-light-on-surface-variant">
                <span>{{ item.code }}</span>
                <span v-if="item.automaticLabor">Automática</span>
                <span>•</span>
                <span class="tabular-nums">S/ {{ item.unitPriceIgv.toFixed(2) }} c/u</span>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-1.5 shrink-0">
            <div
              class="no-print inline-flex items-center border border-light-outline-variant rounded-xs bg-light-surface-container-low"
            >
              <button
                type="button"
                class="w-6 h-6 flex items-center justify-center hover:bg-light-surface-container font-label text-label-md disabled:opacity-40 disabled:cursor-not-allowed"
                :disabled="item.automaticLabor"
                @click="draft.updateQuantity(idx, -1)"
              >
                −
              </button>
              <span class="w-6 text-center font-mono text-mono-sm tabular-nums">{{ item.quantity }}</span>
              <button
                type="button"
                class="w-6 h-6 flex items-center justify-center hover:bg-light-surface-container font-label text-label-md disabled:opacity-40 disabled:cursor-not-allowed"
                :disabled="item.automaticLabor"
                @click="draft.updateQuantity(idx, 1)"
              >
                +
              </button>
            </div>

            <span class="w-16 text-right font-mono text-mono-md tabular-nums text-light-on-surface">
              S/ {{ (item.unitPriceIgv * item.quantity).toFixed(2) }}
            </span>

            <button
              type="button"
              :title="item.automaticLabor ? 'Quitar mano de obra automática (venta solo repuesto)' : 'Eliminar ítem'"
              :aria-label="item.automaticLabor ? 'Quitar mano de obra automática' : 'Eliminar ítem'"
              class="no-print w-6 h-6 inline-flex items-center justify-center rounded-xs text-light-on-surface-variant hover:text-light-error hover:bg-light-error-container"
              @click="draft.removeItem(idx)"
            >
              <span class="material-symbols-outlined text-[15px]">delete</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Manual Labor, Discount & Tax Breakdown -->
      <div
        class="px-gutter-md py-gutter-sm border-t border-light-outline-variant bg-light-surface-container-low flex flex-col gap-gutter-xs shrink-0"
      >
        <div class="no-print flex items-center justify-between gap-gutter-sm pb-gutter-xs border-b border-light-outline-variant">
          <div class="flex flex-col">
            <label for="manual-labor-input" class="font-label text-label-md text-light-on-surface">
              Mano de Obra (S/)
            </label>
            <span class="font-body text-body-sm text-light-on-surface-variant">
              Precio manual inc. IGV (S/ 0 o mayor)
            </span>
          </div>
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-mono-md text-light-on-surface-variant">S/</span>
            <input
              id="manual-labor-input"
              ref="manualLaborInputRef"
              :value="draft.manualLaborAmount"
              type="number"
              min="0"
              step="1"
              inputmode="decimal"
              class="w-20 h-7 px-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-md text-right tabular-nums"
              @keydown="preventNegativeLaborKey"
              @input="handleManualLaborInput"
              @blur="handleManualLaborBlur"
            />
          </div>
        </div>

        <div class="no-print flex items-center justify-between gap-gutter-sm pb-gutter-xs border-b border-light-outline-variant">
          <div class="flex flex-col">
            <label for="discount-input" class="font-label text-label-md text-light-on-surface">
              Descuento Mostrador (%)
            </label>
            <span class="font-body text-body-sm text-light-on-surface-variant">
              Tope máx. {{ auth.maxDiscountPercent }}% ({{ auth.role }})
            </span>
          </div>
          <div class="flex items-center gap-1.5">
            <input
              id="discount-input"
              :value="draft.discountPercent"
              type="number"
              min="0"
              :max="auth.maxDiscountPercent"
              step="1"
              class="w-16 h-7 px-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-md text-right tabular-nums"
              @input="handleDiscountInput"
            />
            <span class="font-mono text-mono-md text-light-on-surface-variant">%</span>
          </div>
        </div>

        <div class="flex items-center justify-between text-light-on-surface-variant">
          <span class="font-body text-body-sm">Subtotal sin IGV (S/)</span>
          <span class="font-mono text-mono-md tabular-nums">S/ {{ draft.taxableSubtotal.toFixed(2) }}</span>
        </div>

        <div v-if="draft.discountAmount > 0" class="flex items-center justify-between text-light-primary">
          <span class="font-body text-body-sm">Descuento ({{ draft.discountPercent }}%)</span>
          <span class="font-mono text-mono-md tabular-nums">- S/ {{ draft.discountAmount.toFixed(2) }}</span>
        </div>

        <div class="flex items-center justify-between text-light-on-surface-variant">
          <span class="font-body text-body-sm">IGV 18% incluido (S/)</span>
          <span class="font-mono text-mono-md tabular-nums">S/ {{ draft.igvAmount.toFixed(2) }}</span>
        </div>

        <div class="flex items-baseline justify-between pt-gutter-xs border-t border-light-outline-variant">
          <span class="font-headline text-headline-md text-light-on-surface">Total a Pagar</span>
          <span class="font-display text-display-lg tabular-nums text-light-on-surface">
            S/ {{ draft.finalTotalIgv.toFixed(2) }}
          </span>
        </div>
      </div>

      <!-- Bottom Fixed Action Grid -->
      <footer
        class="no-print p-gutter-md border-t border-light-outline-variant bg-light-surface-container-lowest flex flex-col gap-gutter-sm shrink-0"
      >
        <button
          type="button"
          :disabled="saving || draft.items.length === 0"
          class="w-full h-10 px-gutter-lg rounded-sm bg-light-primary text-light-on-primary font-label text-label-lg flex items-center justify-center gap-gutter-xs hover:opacity-90 disabled:opacity-50"
          @click="requestActionWithZeroLaborGuard('approve')"
        >
          <span class="material-symbols-outlined text-[18px]">check_circle</span>
          <span>Aprobar Venta (Descontar Stock)</span>
        </button>

        <button
          type="button"
          :disabled="saving || draft.items.length === 0"
          class="w-full h-8 px-gutter-md rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md flex items-center justify-center gap-gutter-xs hover:bg-light-surface-container-low disabled:opacity-50"
          @click="requestActionWithZeroLaborGuard('pending')"
        >
          <span class="material-symbols-outlined text-[16px]">bookmark</span>
          <span>{{ draft.editingQuoteId ? 'Actualizar Pendiente' : 'Guardar Pendiente' }}</span>
        </button>

        <div class="grid grid-cols-2 gap-gutter-sm">
          <button
            type="button"
            :disabled="saving || draft.items.length === 0"
            class="h-8 px-gutter-sm rounded-sm bg-light-surface-container-low border border-light-outline-variant text-light-on-surface font-label text-label-md flex items-center justify-center gap-1.5 hover:bg-light-surface-container disabled:opacity-50"
            @click="requestActionWithZeroLaborGuard('pdf')"
          >
            <span class="material-symbols-outlined text-[16px]">picture_as_pdf</span>
            <span>Descargar PDF</span>
          </button>

          <button
            type="button"
            :disabled="saving || draft.items.length === 0"
            class="h-8 px-gutter-sm rounded-sm bg-success text-on-success font-label text-label-md flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50"
            @click="requestActionWithZeroLaborGuard('whatsapp')"
          >
            <span class="material-symbols-outlined text-[16px]">chat</span>
            <span>Enviar WhatsApp</span>
          </button>
        </div>
      </footer>
    </aside>

    <!-- Zero Manual Labor Confirmation Modal -->
    <div
      v-if="zeroLaborModalOpen"
      data-testid="zero-labor-confirm-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="zero-labor-modal-title"
      class="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-gutter-md"
    >
      <div
        class="w-full max-w-md bg-light-surface-container-lowest border border-light-outline-variant rounded shadow-xl overflow-hidden"
      >
        <div
          class="px-gutter-lg py-gutter-md bg-warning-container text-on-warning-container border-b border-light-outline-variant flex items-center gap-gutter-sm"
        >
          <span class="material-symbols-outlined text-[22px]">warning</span>
          <h3 id="zero-labor-modal-title" class="font-title text-title-md">
            Mano de obra en S/ 0.00
          </h3>
        </div>
        <div class="p-gutter-lg flex flex-col gap-gutter-sm">
          <p class="font-body text-body-md text-light-on-surface">
            No has ingresado ningún monto en <strong>Mano de Obra (S/)</strong> para esta proforma.
          </p>
          <p class="font-body text-body-sm text-light-on-surface-variant">
            Si se te olvidó cobrar la mano de obra, vuelve para ingresar el precio. Si la venta es solo de repuestos,
            puedes continuar con <strong>S/ 0.00</strong>.
          </p>
        </div>
        <div
          class="px-gutter-lg py-gutter-md bg-light-surface-container-low border-t border-light-outline-variant flex items-center justify-end gap-gutter-sm"
        >
          <button
            type="button"
            data-testid="zero-labor-continue-btn"
            class="h-9 px-gutter-md rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md hover:bg-light-surface-container"
            @click="confirmContinueWithZeroLabor"
          >
            Continuar con S/ 0.00
          </button>
          <button
            type="button"
            data-testid="zero-labor-back-btn"
            class="h-9 px-gutter-lg rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
            @click="cancelZeroLaborAndFocusInput"
          >
            Volver y poner precio
          </button>
        </div>
      </div>
    </div>

    <!-- Part Image Preview Modal -->
    <div
      v-if="previewPart"
      data-testid="part-image-preview-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="part-preview-modal-title"
      tabindex="-1"
      class="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-gutter-md"
      @click.self="closePartPreview"
      @keydown.esc="closePartPreview"
    >
      <div
        class="w-full max-w-md bg-light-surface-container-lowest border border-light-outline-variant rounded shadow-xl overflow-hidden"
      >
        <div
          class="px-gutter-lg py-gutter-sm bg-light-surface-container-low border-b border-light-outline-variant flex items-center justify-between gap-gutter-sm"
        >
          <div class="min-w-0">
            <h3 id="part-preview-modal-title" class="font-title text-title-md text-light-on-surface truncate">
              {{ previewPart.name }}
            </h3>
            <p class="font-mono text-mono-sm text-light-on-surface-variant">
              {{ previewPart.sku }} • OEM: {{ previewPart.oemReferenceCode }}
            </p>
          </div>
          <button
            type="button"
            data-testid="part-preview-close-btn"
            aria-label="Cerrar vista previa"
            class="w-7 h-7 rounded-xs border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container inline-flex items-center justify-center shrink-0"
            @click="closePartPreview"
          >
            <span class="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>

        <div class="p-gutter-lg flex flex-col items-center gap-gutter-md">
          <div
            class="w-56 h-56 rounded border border-light-outline-variant bg-light-surface-container-low p-4 flex items-center justify-center"
          >
            <img
              :src="getPartImage(previewPart).src"
              :alt="getPartImage(previewPart).alt"
              class="w-full h-full object-contain"
              @error="handlePartImageError"
            />
          </div>

          <div class="w-full grid grid-cols-2 gap-gutter-sm text-body-sm font-body">
            <div class="px-gutter-sm py-1.5 rounded-xs bg-light-surface-container-low border border-light-outline-variant">
              <div class="text-light-on-surface-variant">Marca / Categoría</div>
              <div class="font-title text-title-sm text-light-on-surface">
                {{ previewPart.brand.replace('_', ' ') }} • {{ previewPart.category }}
              </div>
            </div>
            <div class="px-gutter-sm py-1.5 rounded-xs bg-light-surface-container-low border border-light-outline-variant text-right">
              <div class="text-light-on-surface-variant">Precio (inc. IGV)</div>
              <div class="font-mono text-mono-md font-semibold text-light-on-surface tabular-nums">
                S/ {{ previewPart.salePriceIgv.toFixed(2) }}
              </div>
            </div>
          </div>

          <p class="w-full font-body text-body-sm text-light-on-surface-variant">
            Compatibilidad: <strong class="text-light-on-surface">{{ previewPart.compatibleSummary }}</strong>
          </p>
        </div>

        <div
          class="px-gutter-lg py-gutter-sm bg-light-surface-container-low border-t border-light-outline-variant flex items-center justify-end gap-gutter-sm"
        >
          <button
            type="button"
            class="h-8 px-gutter-md rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md hover:bg-light-surface-container"
            @click="closePartPreview"
          >
            Cerrar
          </button>
          <button
            type="button"
            data-testid="part-preview-add-btn"
            class="h-8 px-gutter-md rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90"
            @click="addPreviewPartAndClose"
          >
            {{ previewPart.currentStock > 0 ? '+ Agregar a proforma' : '+ Cotizar s/stock' }}
          </button>
        </div>
      </div>
    </div>

    <CustomerVehicleQuickModal
      :open="showNewCustomerModal"
      @close="showNewCustomerModal = false"
      @created="onVehicleCreated"
    />

    <StockConflictModal
      :open="conflictModalOpen"
      :quote-number="conflictQuoteNumber"
      :conflicts="conflicts"
      :busy="saving"
      @close="conflictModalOpen = false"
      @substitute="handleSubstituteAndApprove"
      @force-approve="handleForceApproveWithoutStock"
    />
  </main>
</template>
