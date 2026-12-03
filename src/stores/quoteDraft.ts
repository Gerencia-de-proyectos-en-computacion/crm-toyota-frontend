import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useDebounceFn } from '@vueuse/core'
import type { DraftCartLine, LaborRateItem, MaintenanceKit, PartItem, QuoteResponse, VehicleItem } from '@/types/crm'

const DRAFT_STORAGE_KEY = 'crm_toyota_pos_draft_v1'

interface PersistedDraft {
  editingQuoteId: number | null
  editingQuoteNumber: string | null
  selectedVehicle: VehicleItem | null
  mileageAtQuote: number
  manualLaborAmount?: number
  discountPercent: number
  notes: string
  items: DraftCartLine[]
  excludedAutoLaborRateIds?: number[]
  savedAtIso: string
}

export const useQuoteDraftStore = defineStore('quoteDraft', () => {
  const editingQuoteId = ref<number | null>(null)
  const editingQuoteNumber = ref<string | null>(null)
  const selectedVehicle = ref<VehicleItem | null>(null)
  const mileageAtQuote = ref<number>(0)
  const manualLaborAmount = ref<number>(0)
  const discountPercent = ref<number>(0)
  const notes = ref<string>('')
  const items = ref<DraftCartLine[]>([])
  const excludedAutoLaborRateIds = ref<number[]>([])
  const kits = ref<MaintenanceKit[]>([])
  const lastAutosavedLabel = ref<string>('Listo para autoguardado (5s)')

  function restoreFromStorage() {
    if (typeof localStorage === 'undefined') return
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY)
    if (!raw) return
    try {
      const parsed = JSON.parse(raw) as PersistedDraft
      editingQuoteId.value = parsed.editingQuoteId
      editingQuoteNumber.value = parsed.editingQuoteNumber
      selectedVehicle.value = parsed.selectedVehicle
      mileageAtQuote.value = parsed.mileageAtQuote || 0
      manualLaborAmount.value = sanitizeManualLabor(parsed.manualLaborAmount ?? 0)
      discountPercent.value = parsed.discountPercent || 0
      notes.value = parsed.notes || ''
      items.value = Array.isArray(parsed.items)
        ? parsed.items.filter((i) => !i.automaticLabor)
        : []
      excludedAutoLaborRateIds.value = []
      lastAutosavedLabel.value = 'Borrador recuperado de LocalStorage'
    } catch {
      localStorage.removeItem(DRAFT_STORAGE_KEY)
    }
  }

  const persistNow = () => {
    if (typeof localStorage === 'undefined') return
    const payload: PersistedDraft = {
      editingQuoteId: editingQuoteId.value,
      editingQuoteNumber: editingQuoteNumber.value,
      selectedVehicle: selectedVehicle.value,
      mileageAtQuote: mileageAtQuote.value,
      manualLaborAmount: manualLaborAmount.value,
      discountPercent: discountPercent.value,
      notes: notes.value,
      items: items.value,
      excludedAutoLaborRateIds: excludedAutoLaborRateIds.value,
      savedAtIso: new Date().toISOString(),
    }
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload))
    const hhmmss = new Date().toLocaleTimeString('es-PE', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    lastAutosavedLabel.value = `Borrador autoguardado (${hhmmss})`
  }

  // Autoguardado reactivo cada 5 segundos (@vueuse/core — RNF04)
  const debouncedSave = useDebounceFn(persistNow, 5000)

  watch(
    [editingQuoteId, selectedVehicle, mileageAtQuote, manualLaborAmount, discountPercent, notes, items],
    () => {
      debouncedSave()
    },
    { deep: true },
  )

  const totalUnitsCount = computed(() => items.value.reduce((acc, i) => acc + i.quantity, 0))

  const grossTotalIgv = computed(() =>
    round2(
      items.value.reduce((sum, i) => sum + i.unitPriceIgv * i.quantity, 0) +
        sanitizeManualLabor(manualLaborAmount.value),
    ),
  )

  const discountAmount = computed(() =>
    round2((grossTotalIgv.value * clampDiscount(discountPercent.value)) / 100),
  )

  const finalTotalIgv = computed(() => round2(grossTotalIgv.value - discountAmount.value))
  const taxableSubtotal = computed(() => round2(finalTotalIgv.value / 1.18))
  const igvAmount = computed(() => round2(finalTotalIgv.value - taxableSubtotal.value))

  const hasExcludedAutoLabor = computed(() => false)

  function restoreAutomaticLabor() {
    excludedAutoLaborRateIds.value = []
  }

  function configureCatalog(allParts: PartItem[], allKits: MaintenanceKit[]) {
    kits.value = allKits
    const byId = new Map(allParts.map(p => [p.id, p]))
    for (const item of items.value) {
      const part = item.partId === null ? undefined : byId.get(item.partId)
      if (part) {
        item.oemReferenceCode = part.oemReferenceCode
      }
    }
    items.value = items.value.filter(i => !i.automaticLabor)
  }

  function setVehicle(v: VehicleItem) {
    selectedVehicle.value = v
    mileageAtQuote.value = v.currentMileageKm
  }

  function addPart(part: { id: number; sku: string; name: string; brand: string; salePriceIgv: number; automaticLabor?: LaborRateItem | null; oemReferenceCode?: string }) {
    const existing = items.value.find((i) => i.itemType === 'PART' && i.partId === part.id)
    if (existing) {
      existing.quantity += 1
    } else {
      items.value.push({
        itemType: 'PART',
        partId: part.id,
        laborRateId: null,
        code: part.sku,
        description: `${part.name} (${part.brand})`,
        unitPriceIgv: part.salePriceIgv,
        oemReferenceCode: part.oemReferenceCode,
        quantity: 1,
      })
    }
  }

  function addLabor(labor: { id: number; code: string; serviceName: string; priceIgv: number }) {
    const existing = items.value.find((i) => i.itemType === 'LABOR' && i.laborRateId === labor.id && !i.automaticLabor)
    if (existing) {
      existing.quantity += 1
    } else {
      items.value.push({
        itemType: 'LABOR',
        partId: null,
        laborRateId: labor.id,
        code: labor.code,
        description: labor.serviceName,
        unitPriceIgv: labor.priceIgv,
        quantity: 1,
      })
    }
  }

  function loadPreventiveKit(kit: MaintenanceKit) {
    if (!kits.value.some(k => k.id === kit.id)) kits.value.push(kit)
    for (const p of kit.parts) {
      const existing = items.value.find((i) => i.itemType === 'PART' && i.partId === p.partId)
      if (!existing) {
        items.value.push({
          itemType: 'PART',
          partId: p.partId,
          laborRateId: null,
          code: p.sku,
          description: `${p.name} (${p.brand})`,
          unitPriceIgv: p.unitPriceIgv,
          oemReferenceCode: p.oemReferenceCode,
          quantity: p.quantity,
        })
      }
    }
    if (kit.laborRate && manualLaborAmount.value === 0) {
      manualLaborAmount.value = sanitizeManualLabor(kit.laborRate.priceIgv)
    }
  }

  function updateQuantity(index: number, delta: number) {
    const target = items.value[index]
    if (!target || target.automaticLabor) return
    target.quantity += delta
    if (target.quantity <= 0) {
      items.value.splice(index, 1)
    }
  }

  function removeItem(index: number) {
    const target = items.value[index]
    if (!target) return
    items.value.splice(index, 1)
  }

  function setManualLaborAmount(rawAmount: number) {
    manualLaborAmount.value = sanitizeManualLabor(rawAmount)
  }

  function setCappedDiscount(rawPct: number, maxAllowed: number) {
    const clean = Number.isFinite(rawPct) ? rawPct : 0
    discountPercent.value = Math.min(maxAllowed, Math.max(0, clean))
  }

  function loadExistingQuoteForEdit(quote: QuoteResponse, vehicle: VehicleItem) {
    editingQuoteId.value = quote.id
    editingQuoteNumber.value = quote.quoteNumber
    selectedVehicle.value = vehicle
    mileageAtQuote.value = quote.mileageAtQuote
    manualLaborAmount.value = sanitizeManualLabor(quote.manualLaborAmount ?? 0)
    discountPercent.value = quote.discountPercent
    notes.value = quote.notes ?? ''
    items.value = quote.items.map((qi) => ({
      itemType: qi.itemType,
      partId: qi.partId,
      laborRateId: qi.laborRateId,
      code: qi.itemCode,
      description: qi.description,
      unitPriceIgv: qi.unitPriceIgv,
      quantity: qi.quantity,
      automaticLabor: qi.automaticLabor,
      suggestedLabor: qi.suggestedLabor,
      oemReferenceCode: qi.oemReferenceCode,
    }))
    excludedAutoLaborRateIds.value = []
    persistNow()
  }

  function clearDraft() {
    editingQuoteId.value = null
    editingQuoteNumber.value = null
    manualLaborAmount.value = 0
    discountPercent.value = 0
    notes.value = ''
    items.value = []
    excludedAutoLaborRateIds.value = []
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(DRAFT_STORAGE_KEY)
    }
    lastAutosavedLabel.value = 'Borrador limpio'
  }

  restoreFromStorage()

  return {
    editingQuoteId,
    editingQuoteNumber,
    selectedVehicle,
    mileageAtQuote,
    manualLaborAmount,
    discountPercent,
    notes,
    items,
    excludedAutoLaborRateIds,
    hasExcludedAutoLabor,
    lastAutosavedLabel,
    totalUnitsCount,
    grossTotalIgv,
    discountAmount,
    finalTotalIgv,
    taxableSubtotal,
    igvAmount,
    configureCatalog,
    restoreAutomaticLabor,
    setVehicle,
    addPart,
    addLabor,
    loadPreventiveKit,
    updateQuantity,
    removeItem,
    setManualLaborAmount,
    setCappedDiscount,
    loadExistingQuoteForEdit,
    clearDraft,
    persistNow,
  }
})

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

function sanitizeManualLabor(n: number): number {
  if (!Number.isFinite(n) || n < 0) return 0
  return round2(n)
}

function clampDiscount(n: number): number {
  if (!Number.isFinite(n) || n < 0) return 0
  if (n > 15) return 15
  return n
}
