<script setup lang="ts">
import CustomerTypeFilter from '@/components/CustomerTypeFilter.vue'
import type { CustomerType, DocumentType, QuoteResponse, VehicleItem } from '@/types/crm'
import { matchesCustomerType } from '@/utils/customers'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, extractErrorMessage } from '@/services/api'
import { useQuoteDraftStore } from '@/stores/quoteDraft'
import { useToastStore } from '@/stores/toast'
import CustomerVehicleQuickModal from '@/components/CustomerVehicleQuickModal.vue'

const router = useRouter()
const draft = useQuoteDraftStore()
const toast = useToastStore()

const vehicles = ref<VehicleItem[]>([])
const quotes = ref<QuoteResponse[]>([])
const query = ref('')
const customerType = ref<CustomerType>('ALL')
const showNewModal = ref(false)
const expandedCustomerIds = ref<number[]>([])

type CustomerSortKey = 'customerName' | 'vehicles' | 'mileage' | 'activity'
const sortKey = ref<CustomerSortKey>('customerName')
const sortDir = ref<'asc' | 'desc'>('asc')

const preselectedOwner = ref<{
  id: number
  documentType: DocumentType
  documentNumber: string
  fullName: string
  phone: string
} | null>(null)

interface CustomerPortfolioRow {
  customerId: number
  customerName: string
  customerDocumentType: DocumentType
  customerDocumentNumber: string
  customerPhone: string
  vehicles: VehicleItem[]
  pendingQuotes: QuoteResponse[]
  lastAttendedIso: string | null
  maxMileageKm: number
}

function isAnonymousRecord(v: VehicleItem): boolean {
  return v.licensePlate.toUpperCase().startsWith('ANON-') || v.customerDocumentNumber.startsWith('0000')
}

const customerRows = computed<CustomerPortfolioRow[]>(() => {
  const realVehicles = vehicles.value.filter((v) => !isAnonymousRecord(v))
  const byCustomer = new Map<number, VehicleItem[]>()
  for (const v of realVehicles) {
    const list = byCustomer.get(v.customerId) ?? []
    list.push(v)
    byCustomer.set(v.customerId, list)
  }

  const quotesByCustomer = new Map<number, QuoteResponse[]>()
  for (const q of quotes.value) {
    const list = quotesByCustomer.get(q.customerId) ?? []
    list.push(q)
    quotesByCustomer.set(q.customerId, list)
  }

  const rows: CustomerPortfolioRow[] = []
  for (const [customerId, custVehicles] of byCustomer.entries()) {
    const first = custVehicles[0]!
    const custQuotes = quotesByCustomer.get(customerId) ?? []
    const pendingQuotes = custQuotes.filter((q) => q.status === 'PENDIENTE')
    const attendedQuotes = custQuotes
      .filter((q) => q.status === 'CERRADA' || q.status === 'APROBADA')
      .map((q) => q.closedAt || q.updatedAt || q.createdAt)
      .sort((a, b) => b.localeCompare(a))

    const lastAttendedIso = attendedQuotes[0] ?? null
    const maxMileageKm = custVehicles.reduce((max, v) => Math.max(max, v.currentMileageKm), 0)

    rows.push({
      customerId,
      customerName: first.customerName,
      customerDocumentType: first.customerDocumentType,
      customerDocumentNumber: first.customerDocumentNumber,
      customerPhone: first.customerPhone,
      vehicles: [...custVehicles].sort((a, b) => a.licensePlate.localeCompare(b.licensePlate, 'es')),
      pendingQuotes,
      lastAttendedIso,
      maxMileageKm,
    })
  }
  return rows
})

function toggleSort(key: CustomerSortKey) {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    sortDir.value = key === 'mileage' || key === 'activity' ? 'desc' : 'asc'
  }
}

function sortIcon(key: CustomerSortKey): string {
  if (sortKey.value !== key) return 'unfold_more'
  return sortDir.value === 'asc' ? 'arrow_upward' : 'arrow_downward'
}

const displayedCustomers = computed(() => {
  const filtered = customerRows.value.filter((c) =>
    matchesCustomerType(customerType.value, c.customerDocumentType, c.customerDocumentNumber),
  )
  const dir = sortDir.value === 'asc' ? 1 : -1
  return [...filtered].sort((a, b) => {
    let cmp = 0
    if (sortKey.value === 'customerName') {
      cmp = a.customerName.localeCompare(b.customerName, 'es')
    } else if (sortKey.value === 'vehicles') {
      const aLabel = a.vehicles.length === 1 ? `${a.vehicles[0]!.licensePlate} ${a.vehicles[0]!.model}` : `${a.vehicles.length} autos`
      const bLabel = b.vehicles.length === 1 ? `${b.vehicles[0]!.licensePlate} ${b.vehicles[0]!.model}` : `${b.vehicles.length} autos`
      cmp = a.vehicles.length !== b.vehicles.length ? a.vehicles.length - b.vehicles.length : aLabel.localeCompare(bLabel, 'es')
    } else if (sortKey.value === 'mileage') {
      cmp = a.maxMileageKm - b.maxMileageKm
    } else if (sortKey.value === 'activity') {
      const aScore = a.pendingQuotes.length > 0 ? 1 : 0
      const bScore = b.pendingQuotes.length > 0 ? 1 : 0
      if (aScore !== bScore) {
        cmp = aScore - bScore
      } else {
        cmp = (a.lastAttendedIso ?? '').localeCompare(b.lastAttendedIso ?? '')
      }
    }
    return cmp * dir
  })
})

function isExpanded(customerId: number): boolean {
  return expandedCustomerIds.value.includes(customerId)
}

function toggleExpanded(customerId: number) {
  if (isExpanded(customerId)) {
    expandedCustomerIds.value = expandedCustomerIds.value.filter((id) => id !== customerId)
  } else {
    expandedCustomerIds.value = [...expandedCustomerIds.value, customerId]
  }
}

function formatDateLima(iso: string | null): string {
  if (!iso) return 'Sin atenciones'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d)
}

async function fetchPortfolio() {
  try {
    const [vehRes, quotesRes] = await Promise.all([
      api.get<VehicleItem[]>('/api/v1/vehicles', {
        params: query.value.trim() ? { q: query.value.trim() } : {},
      }),
      api.get<QuoteResponse[]>('/api/v1/quotes'),
    ])
    vehicles.value = vehRes.data
    quotes.value = quotesRes.data
  } catch (err) {
    toast.show(extractErrorMessage(err, 'Error consultando cartera de clientes'), 'error')
  }
}

async function fetchVehiclesOnly() {
  try {
    const { data } = await api.get<VehicleItem[]>('/api/v1/vehicles', {
      params: query.value.trim() ? { q: query.value.trim() } : {},
    })
    vehicles.value = data
  } catch (err) {
    toast.show(extractErrorMessage(err, 'Error consultando cartera vehicular'), 'error')
  }
}

function openFreshModal() {
  preselectedOwner.value = null
  showNewModal.value = true
}

function openAddSecondVehicle(c: CustomerPortfolioRow) {
  preselectedOwner.value = {
    id: c.customerId,
    documentType: c.customerDocumentType,
    documentNumber: c.customerDocumentNumber,
    fullName: c.customerName,
    phone: c.customerPhone,
  }
  showNewModal.value = true
}

function sendToPos(v: VehicleItem) {
  draft.setVehicle(v)
  router.push('/pos')
}

function openPendingQuoteInPos(q: QuoteResponse, custVehicles: VehicleItem[]) {
  const matched = custVehicles.find((v) => v.id === q.vehicleId) ?? custVehicles[0]
  if (!matched) return
  draft.loadExistingQuoteForEdit(q, matched)
  router.push('/pos')
}

async function onCreated() {
  await fetchPortfolio()
}

onMounted(() => {
  fetchPortfolio()
})
</script>

<template>
  <main class="p-gutter-md flex flex-col gap-gutter-md h-[calc(100dvh-3rem)] min-h-[540px]">
    <div
      class="shrink-0 bg-light-surface-container-lowest border border-light-outline-variant rounded px-gutter-lg py-gutter-sm flex items-center justify-between gap-gutter-md flex-wrap"
    >
      <div>
        <h2 class="font-headline text-headline-lg text-light-on-surface">
          Cartera de Clientes y Flota Toyota
        </h2>
        <p class="font-body text-body-sm text-light-on-surface-variant">
          Cada fila representa un cliente o empresa; despliega su flota cuando tiene 2 o más vehículos Toyota registrados
        </p>
      </div>

      <div class="flex items-center gap-gutter-sm flex-wrap">
        <CustomerTypeFilter v-model="customerType" />
        <input
          v-model="query"
          type="search"
          placeholder="Buscar placa (ABC123), DNI/RUC o titular..."
          class="h-8 w-64 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-low font-body text-body-sm"
          @input="fetchVehiclesOnly"
        />
        <button
          type="button"
          class="inline-flex items-center gap-1 h-9 px-gutter-lg rounded-sm bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90"
          @click="openFreshModal"
        >
          <span class="material-symbols-outlined text-[18px]">person_add</span>
          <span>+ Nuevo Cliente / Vehículo</span>
        </button>
      </div>
    </div>

    <section
      class="flex-1 min-h-0 flex flex-col bg-light-surface-container-lowest border border-light-outline-variant rounded overflow-hidden"
    >
      <div class="pos-scroll flex-1 min-h-0 overflow-y-auto overflow-x-auto">
        <table class="w-full border-collapse text-left">
          <thead class="sticky top-0 z-10 bg-light-surface-container-low border-b border-light-outline-variant">
            <tr>
              <th
                class="px-gutter-sm py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase"
                :aria-sort="sortKey === 'customerName' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'"
              >
                <button
                  type="button"
                  data-sort="customerName"
                  class="inline-flex items-center gap-1 uppercase hover:text-light-on-surface transition-colors"
                  :class="sortKey === 'customerName' ? 'text-light-primary' : ''"
                  @click="toggleSort('customerName')"
                >
                  <span>Titular / Empresa</span>
                  <span class="material-symbols-outlined text-[15px]">{{ sortIcon('customerName') }}</span>
                </button>
              </th>
              <th
                class="px-gutter-sm py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase"
                :aria-sort="sortKey === 'vehicles' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'"
              >
                <button
                  type="button"
                  data-sort="vehicles"
                  class="inline-flex items-center gap-1 uppercase hover:text-light-on-surface transition-colors"
                  :class="sortKey === 'vehicles' ? 'text-light-primary' : ''"
                  @click="toggleSort('vehicles')"
                >
                  <span>Vehículo(s) Toyota</span>
                  <span class="material-symbols-outlined text-[15px]">{{ sortIcon('vehicles') }}</span>
                </button>
              </th>
              <th
                class="px-gutter-sm py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase"
                :aria-sort="sortKey === 'mileage' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'"
              >
                <button
                  type="button"
                  data-sort="mileage"
                  class="inline-flex items-center gap-1 uppercase hover:text-light-on-surface transition-colors"
                  :class="sortKey === 'mileage' ? 'text-light-primary' : ''"
                  @click="toggleSort('mileage')"
                >
                  <span>Kilometraje</span>
                  <span class="material-symbols-outlined text-[15px]">{{ sortIcon('mileage') }}</span>
                </button>
              </th>
              <th
                class="px-gutter-sm py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase"
                :aria-sort="sortKey === 'activity' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'"
              >
                <button
                  type="button"
                  data-sort="activity"
                  class="inline-flex items-center gap-1 uppercase hover:text-light-on-surface transition-colors"
                  :class="sortKey === 'activity' ? 'text-light-primary' : ''"
                  @click="toggleSort('activity')"
                >
                  <span>Última Atención / Pendiente</span>
                  <span class="material-symbols-outlined text-[15px]">{{ sortIcon('activity') }}</span>
                </button>
              </th>
              <th
                class="px-gutter-sm py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase text-right"
              >
                Acciones
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-light-outline-variant">
            <template v-for="c in displayedCustomers" :key="c.customerId">
              <tr
                data-testid="customer-row"
                class="hover:bg-light-surface-container-low transition-colors"
                :class="isExpanded(c.customerId) ? 'bg-light-surface-container-low/70' : ''"
              >
                <!-- Titular / Empresa -->
                <td class="px-gutter-sm py-2.5 align-middle">
                  <div class="font-title text-title-sm text-light-on-surface">{{ c.customerName }}</div>
                  <div class="font-mono text-mono-sm text-light-on-surface-variant">
                    {{ c.customerDocumentType }} {{ c.customerDocumentNumber }} • {{ c.customerPhone }}
                  </div>
                </td>

                <!-- Vehículo(s) Toyota -->
                <td class="px-gutter-sm py-2.5 align-middle">
                  <div v-if="c.vehicles.length === 1" class="flex items-center gap-2 flex-wrap">
                    <span class="px-2 py-0.5 rounded-xs bg-light-on-surface text-light-surface-bright font-mono text-mono-sm">
                      {{ c.vehicles[0]!.licensePlate }}
                    </span>
                    <div>
                      <div class="font-title text-title-sm text-light-on-surface">
                        Toyota {{ c.vehicles[0]!.model }} {{ c.vehicles[0]!.trimVersion }}
                      </div>
                      <div class="font-mono text-mono-sm text-light-on-surface-variant">
                        Año {{ c.vehicles[0]!.manufactureYear }}
                      </div>
                    </div>
                  </div>
                  <div v-else class="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="fleet-expand-btn"
                      :aria-expanded="isExpanded(c.customerId)"
                      class="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container font-label text-label-md text-light-primary transition-colors"
                      @click="toggleExpanded(c.customerId)"
                    >
                      <span class="material-symbols-outlined text-[16px]">directions_car</span>
                      <span>{{ c.vehicles.length }} vehículos Toyota</span>
                      <span
                        class="material-symbols-outlined text-[18px] transition-transform"
                        :class="isExpanded(c.customerId) ? 'rotate-180' : ''"
                      >
                        keyboard_arrow_down
                      </span>
                    </button>
                  </div>
                </td>

                <!-- Kilometraje -->
                <td class="px-gutter-sm py-2.5 align-middle font-mono text-mono-md tabular-nums">
                  <span v-if="c.vehicles.length === 1">
                    {{ c.vehicles[0]!.currentMileageKm.toLocaleString('es-PE') }} km
                  </span>
                  <span v-else class="font-body text-body-sm text-light-on-surface-variant">
                    Ver detalle ({{ c.vehicles.length }} autos)
                  </span>
                </td>

                <!-- Última Atención / Cotización Pendiente -->
                <td class="px-gutter-sm py-2.5 align-middle">
                  <div class="flex flex-col items-start gap-1">
                    <button
                      v-if="c.pendingQuotes.length > 0"
                      type="button"
                      data-testid="customer-pending-quote-badge"
                      class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm hover:opacity-90"
                      title="Abrir cotización pendiente en POS"
                      @click="openPendingQuoteInPos(c.pendingQuotes[0]!, c.vehicles)"
                    >
                      <span class="material-symbols-outlined text-[13px]">pending_actions</span>
                      <span>
                        Pendiente: {{ c.pendingQuotes[0]!.quoteNumber }}
                        <template v-if="c.pendingQuotes.length > 1"> (+{{ c.pendingQuotes.length - 1 }})</template>
                      </span>
                    </button>
                    <span class="font-body text-body-sm text-light-on-surface-variant">
                      Última atención: <strong class="text-light-on-surface">{{ formatDateLima(c.lastAttendedIso) }}</strong>
                    </span>
                  </div>
                </td>

                <!-- Acciones -->
                <td class="px-gutter-sm py-2.5 align-middle text-right">
                  <div class="inline-flex items-center gap-1">
                    <button
                      type="button"
                      title="Agregar otro vehículo Toyota a este mismo cliente"
                      class="h-7 px-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container font-label text-label-sm"
                      @click="openAddSecondVehicle(c)"
                    >
                      + Otro Auto
                    </button>
                    <button
                      v-if="c.vehicles.length === 1"
                      type="button"
                      class="h-7 px-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm hover:opacity-90"
                      @click="sendToPos(c.vehicles[0]!)"
                    >
                      Cotizar
                    </button>
                    <button
                      v-else
                      type="button"
                      class="h-7 px-2.5 rounded-sm bg-light-secondary text-light-on-secondary font-label text-label-sm hover:opacity-90 inline-flex items-center gap-1"
                      @click="toggleExpanded(c.customerId)"
                    >
                      <span>{{ isExpanded(c.customerId) ? 'Ocultar' : 'Ver flota' }}</span>
                    </button>
                  </div>
                </td>
              </tr>

              <!-- Inline Expandable Fleet Row (Inside Table Flow — Never Clipped) -->
              <tr
                v-if="c.vehicles.length >= 2 && isExpanded(c.customerId)"
                data-testid="fleet-expanded-row"
                class="bg-light-surface-container-low/60"
              >
                <td colspan="5" class="px-gutter-lg py-gutter-sm">
                  <div class="rounded border border-light-outline-variant bg-light-surface-container-lowest overflow-hidden">
                    <div
                      class="px-gutter-md py-1.5 bg-light-surface-container-low border-b border-light-outline-variant flex items-center justify-between"
                    >
                      <span class="font-label text-label-sm text-light-on-surface-variant uppercase">
                        Vehículos registrados de {{ c.customerName }} ({{ c.vehicles.length }})
                      </span>
                      <span class="font-body text-body-sm text-light-on-surface-variant">
                        Selecciona un vehículo para cotizar en mostrador
                      </span>
                    </div>
                    <table class="w-full border-collapse text-left">
                      <thead class="bg-light-surface-container-low/50 border-b border-light-outline-variant">
                        <tr>
                          <th class="px-gutter-sm py-1.5 font-label text-label-sm text-light-on-surface-variant uppercase">
                            Placa
                          </th>
                          <th class="px-gutter-sm py-1.5 font-label text-label-sm text-light-on-surface-variant uppercase">
                            Modelo Toyota & Año
                          </th>
                          <th class="px-gutter-sm py-1.5 font-label text-label-sm text-light-on-surface-variant uppercase">
                            Kilometraje
                          </th>
                          <th class="px-gutter-sm py-1.5 font-label text-label-sm text-light-on-surface-variant uppercase">
                            Kit Sugerido
                          </th>
                          <th
                            class="px-gutter-sm py-1.5 font-label text-label-sm text-light-on-surface-variant uppercase text-right"
                          >
                            Acción
                          </th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-light-outline-variant">
                        <tr
                          v-for="fv in c.vehicles"
                          :key="fv.id"
                          class="hover:bg-light-surface-container-low transition-colors"
                        >
                          <td class="px-gutter-sm py-2">
                            <span
                              class="px-2 py-0.5 rounded-xs bg-light-on-surface text-light-surface-bright font-mono text-mono-sm"
                            >
                              {{ fv.licensePlate }}
                            </span>
                          </td>
                          <td class="px-gutter-sm py-2">
                            <div class="font-title text-title-sm text-light-on-surface">
                              Toyota {{ fv.model }} {{ fv.trimVersion }}
                            </div>
                            <div class="font-mono text-mono-sm text-light-on-surface-variant">
                              Año {{ fv.manufactureYear }}
                            </div>
                          </td>
                          <td class="px-gutter-sm py-2 font-mono text-mono-md tabular-nums">
                            {{ fv.currentMileageKm.toLocaleString('es-PE') }} km
                          </td>
                          <td class="px-gutter-sm py-2 font-body text-body-sm text-light-on-surface-variant">
                            {{ fv.suggestedPreventiveKit ? fv.suggestedPreventiveKit.name : 'Estándar' }}
                          </td>
                          <td class="px-gutter-sm py-2 text-right">
                            <button
                              type="button"
                              class="h-7 px-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm hover:opacity-90"
                              @click="sendToPos(fv)"
                            >
                              Cotizar
                            </button>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </section>

    <CustomerVehicleQuickModal
      :open="showNewModal"
      :preselected-customer="preselectedOwner"
      @close="showNewModal = false"
      @created="onCreated"
    />
  </main>
</template>
