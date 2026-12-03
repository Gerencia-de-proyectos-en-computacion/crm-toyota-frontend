<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type {
  ReceptionistSalesResponse,
  StaffMemberItem,
  WarehouseActivityItem,
} from '@/types/crm'
import { api, extractErrorMessage } from '@/services/api'
import { useToastStore } from '@/stores/toast'

const toast = useToastStore()

type StaffTab = 'TEAM' | 'RECEPTIONIST_SALES' | 'WAREHOUSE_LOG'
const activeTab = ref<StaffTab>('TEAM')

const staff = ref<StaffMemberItem[]>([])
const loadingStaff = ref(false)

// Receptionist daily sales state
const selectedReceptionistId = ref<number | null>(null)
const salesDays = ref<number>(14)
const salesReport = ref<ReceptionistSalesResponse | null>(null)
const loadingSales = ref(false)

// Warehouse activity state
const selectedWarehouseUsername = ref<string>('ALL')
const warehouseSearch = ref('')
const warehouseLogs = ref<WarehouseActivityItem[]>([])
const loadingWarehouse = ref(false)

// Create worker modal state
const createModalOpen = ref(false)
const creating = ref(false)
const createError = ref('')
const newFullName = ref('')
const newUsername = ref('')
const newPassword = ref('')
const newStationLabel = ref('')
const newRole = ref<'RECEPCIONISTA' | 'ALMACEN'>('RECEPCIONISTA')

// Delete confirmation modal state
const deletingTarget = ref<StaffMemberItem | null>(null)
const deleting = ref(false)

const receptionists = computed(() =>
  staff.value.filter((u) => u.role === 'RECEPCIONISTA' || u.role === 'ADMIN'),
)
const warehouseWorkers = computed(() =>
  staff.value.filter((u) => u.role === 'ALMACEN' || u.role === 'ADMIN'),
)

const maxDailySalesCount = computed(() => {
  if (!salesReport.value || salesReport.value.dailySeries.length === 0) return 1
  return Math.max(1, ...salesReport.value.dailySeries.map((p) => p.salesCount))
})

const avgDailySales = computed(() => {
  if (!salesReport.value || salesReport.value.days <= 0) return 0
  return salesReport.value.totalSalesCount / salesReport.value.days
})

const filteredWarehouseLogs = computed(() => {
  const q = warehouseSearch.value.trim().toLowerCase()
  return warehouseLogs.value.filter((row) => {
    const workerOk =
      selectedWarehouseUsername.value === 'ALL' ||
      row.performedBy.toLowerCase() === selectedWarehouseUsername.value.toLowerCase()
    const textOk =
      !q ||
      row.workerFullName.toLowerCase().includes(q) ||
      row.performedBy.toLowerCase().includes(q) ||
      row.sku.toLowerCase().includes(q) ||
      row.partName.toLowerCase().includes(q) ||
      (row.supplierName ?? '').toLowerCase().includes(q)
    return workerOk && textOk
  })
})

function formatDateTimeLima(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d)
}

async function fetchStaff() {
  loadingStaff.value = true
  try {
    const { data } = await api.get<StaffMemberItem[]>('/api/v1/staff')
    staff.value = data
    if (selectedReceptionistId.value === null) {
      const firstRec = data.find((u) => u.role === 'RECEPCIONISTA') ?? data[0]
      if (firstRec) {
        selectedReceptionistId.value = firstRec.id
      }
    }
  } catch (err) {
    toast.show(extractErrorMessage(err, 'Error cargando lista de trabajadores'), 'error')
  } finally {
    loadingStaff.value = false
  }
}

async function fetchReceptionistSales() {
  if (!selectedReceptionistId.value) return
  loadingSales.value = true
  try {
    const { data } = await api.get<ReceptionistSalesResponse>(
      `/api/v1/staff/receptionists/${selectedReceptionistId.value}/daily-sales`,
      { params: { days: salesDays.value } },
    )
    salesReport.value = data
  } catch (err) {
    toast.show(extractErrorMessage(err, 'Error cargando gráfico de ventas diarias'), 'error')
  } finally {
    loadingSales.value = false
  }
}

async function fetchWarehouseActivity() {
  loadingWarehouse.value = true
  try {
    const { data } = await api.get<WarehouseActivityItem[]>('/api/v1/staff/warehouse-activity')
    warehouseLogs.value = data
  } catch (err) {
    toast.show(extractErrorMessage(err, 'Error cargando registro de ingresos de almacén'), 'error')
  } finally {
    loadingWarehouse.value = false
  }
}

async function openReceptionistChart(member: StaffMemberItem) {
  selectedReceptionistId.value = member.id
  activeTab.value = 'RECEPTIONIST_SALES'
  await fetchReceptionistSales()
}

async function openWarehouseLogFor(member: StaffMemberItem) {
  selectedWarehouseUsername.value = member.username
  activeTab.value = 'WAREHOUSE_LOG'
  if (warehouseLogs.value.length === 0) {
    await fetchWarehouseActivity()
  }
}

function openCreateModal() {
  createError.value = ''
  newFullName.value = ''
  newUsername.value = ''
  newPassword.value = ''
  newRole.value = 'RECEPCIONISTA'
  newStationLabel.value = 'Caja 03'
  createModalOpen.value = true
}

function handleRoleChange() {
  if (!newStationLabel.value.trim() || newStationLabel.value === 'Caja 03' || newStationLabel.value === 'Almacén 02') {
    newStationLabel.value = newRole.value === 'RECEPCIONISTA' ? 'Caja 03' : 'Almacén 02'
  }
}

async function submitCreateStaff() {
  createError.value = ''
  creating.value = true
  try {
    const { data } = await api.post<StaffMemberItem>('/api/v1/staff', {
      fullName: newFullName.value.trim(),
      username: newUsername.value.trim().toLowerCase(),
      password: newPassword.value,
      stationLabel: newStationLabel.value.trim(),
      role: newRole.value,
    })
    createModalOpen.value = false
    toast.show(`Trabajador ${data.fullName} (${data.role}) creado correctamente`)
    await fetchStaff()
  } catch (err) {
    createError.value = extractErrorMessage(err, 'No se pudo crear el trabajador.')
  } finally {
    creating.value = false
  }
}

async function confirmDeleteStaff() {
  if (!deletingTarget.value) return
  deleting.value = true
  try {
    const removed = deletingTarget.value
    await api.delete(`/api/v1/staff/${removed.id}`)
    deletingTarget.value = null
    toast.show(`Trabajador ${removed.fullName} eliminado del equipo activo`)
    await fetchStaff()
  } catch (err) {
    toast.show(extractErrorMessage(err, 'No se pudo eliminar el trabajador'), 'error')
  } finally {
    deleting.value = false
  }
}

onMounted(async () => {
  await Promise.all([fetchStaff(), fetchWarehouseActivity()])
  if (selectedReceptionistId.value) {
    await fetchReceptionistSales()
  }
})
</script>

<template>
  <main class="p-gutter-md flex flex-col gap-gutter-md">
    <!-- Header Banner -->
    <div
      class="bg-light-surface-container-lowest border border-light-outline-variant rounded px-gutter-lg py-gutter-sm flex items-center justify-between gap-gutter-md flex-wrap"
    >
      <div>
        <h2 class="font-headline text-headline-lg text-light-on-surface">
          Gestión de Trabajadores y Desempeño
        </h2>
        <p class="font-body text-body-sm text-light-on-surface-variant">
          Administra recepcionistas y almaceneros, revisa ventas diarias en gráfico y audita ingresos de productos por responsable
        </p>
      </div>

      <button
        type="button"
        data-testid="open-create-staff-btn"
        class="inline-flex items-center gap-1.5 h-9 px-gutter-lg rounded-sm bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90"
        @click="openCreateModal"
      >
        <span class="material-symbols-outlined text-[18px]">person_add</span>
        <span>+ Nuevo Trabajador</span>
      </button>
    </div>

    <!-- Main Tabbed Card -->
    <section
      class="bg-light-surface-container-lowest border border-light-outline-variant rounded flex flex-col overflow-hidden"
    >
      <div
        role="tablist"
        class="px-gutter-md pt-gutter-sm border-b border-light-outline-variant flex items-center gap-gutter-lg flex-wrap"
      >
        <button
          type="button"
          role="tab"
          data-testid="tab-staff-team"
          class="pb-gutter-sm border-b-2 font-label text-label-lg transition-colors"
          :class="
            activeTab === 'TEAM'
              ? 'border-light-primary text-light-primary'
              : 'border-transparent text-light-on-surface-variant hover:text-light-on-surface'
          "
          @click="activeTab = 'TEAM'"
        >
          Equipo de Trabajo ({{ staff.length }})
        </button>

        <button
          type="button"
          role="tab"
          data-testid="tab-staff-sales"
          class="pb-gutter-sm border-b-2 font-label text-label-lg transition-colors"
          :class="
            activeTab === 'RECEPTIONIST_SALES'
              ? 'border-light-primary text-light-primary'
              : 'border-transparent text-light-on-surface-variant hover:text-light-on-surface'
          "
          @click="activeTab = 'RECEPTIONIST_SALES'; fetchReceptionistSales()"
        >
          Ventas Diarias (Recepcionistas)
        </button>

        <button
          type="button"
          role="tab"
          data-testid="tab-staff-warehouse"
          class="pb-gutter-sm border-b-2 font-label text-label-lg transition-colors"
          :class="
            activeTab === 'WAREHOUSE_LOG'
              ? 'border-light-primary text-light-primary'
              : 'border-transparent text-light-on-surface-variant hover:text-light-on-surface'
          "
          @click="activeTab = 'WAREHOUSE_LOG'; fetchWarehouseActivity()"
        >
          Ingresos de Almacén ({{ warehouseLogs.length }})
        </button>
      </div>

      <!-- TAB 1: TEAM MANAGEMENT -->
      <div v-if="activeTab === 'TEAM'" class="overflow-x-auto">
        <table class="w-full border-collapse text-left">
          <thead class="bg-light-surface-container-low border-b border-light-outline-variant">
            <tr>
              <th class="px-gutter-md py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase">
                Trabajador
              </th>
              <th class="px-gutter-sm py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase">
                Usuario
              </th>
              <th class="px-gutter-sm py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase">
                Rol
              </th>
              <th class="px-gutter-sm py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase">
                Estación / Área
              </th>
              <th class="px-gutter-sm py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase">
                Actividad Registrada
              </th>
              <th
                class="px-gutter-md py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase text-right"
              >
                Acciones
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-light-outline-variant">
            <tr
              v-for="m in staff"
              :key="m.id"
              data-testid="staff-row"
              class="hover:bg-light-surface-container-low transition-colors"
            >
              <td class="px-gutter-md py-2.5">
                <div class="font-title text-title-sm text-light-on-surface">{{ m.fullName }}</div>
              </td>
              <td class="px-gutter-sm py-2.5 font-mono text-mono-md text-light-on-surface-variant">
                @{{ m.username }}
              </td>
              <td class="px-gutter-sm py-2.5">
                <span
                  class="inline-flex items-center px-2 py-0.5 rounded-full font-label text-label-sm"
                  :class="{
                    'bg-light-primary-container text-light-on-primary-container': m.role === 'ADMIN',
                    'bg-info-container text-on-info-container': m.role === 'RECEPCIONISTA',
                    'bg-warning-container text-on-warning-container': m.role === 'ALMACEN',
                  }"
                >
                  {{ m.role }}
                </span>
              </td>
              <td class="px-gutter-sm py-2.5 font-body text-body-sm text-light-on-surface-variant">
                {{ m.stationLabel }}
              </td>
              <td class="px-gutter-sm py-2.5 font-mono text-mono-sm text-light-on-surface">
                <span v-if="m.role === 'ALMACEN'">
                  {{ m.stockEntriesCount }} ingreso(s) de stock
                </span>
                <span v-else>
                  {{ m.salesCount }} venta(s) • S/ {{ m.totalSalesSoles.toFixed(2) }}
                </span>
              </td>
              <td class="px-gutter-md py-2.5 text-right">
                <div class="inline-flex items-center gap-1.5">
                  <button
                    v-if="m.role === 'RECEPCIONISTA' || m.role === 'ADMIN'"
                    type="button"
                    class="h-7 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container font-label text-label-sm inline-flex items-center gap-1"
                    @click="openReceptionistChart(m)"
                  >
                    <span class="material-symbols-outlined text-[15px]">bar_chart</span>
                    <span>Ventas/día</span>
                  </button>
                  <button
                    v-if="m.role === 'ALMACEN'"
                    type="button"
                    class="h-7 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container font-label text-label-sm inline-flex items-center gap-1"
                    @click="openWarehouseLogFor(m)"
                  >
                    <span class="material-symbols-outlined text-[15px]">inventory</span>
                    <span>Ver ingresos</span>
                  </button>
                  <button
                    v-if="m.role !== 'ADMIN'"
                    type="button"
                    data-testid="delete-staff-btn"
                    class="h-7 px-2.5 rounded-sm border border-light-error/40 text-light-error bg-light-surface-container-lowest hover:bg-light-error-container font-label text-label-sm inline-flex items-center gap-1"
                    @click="deletingTarget = m"
                  >
                    <span class="material-symbols-outlined text-[15px]">delete</span>
                    <span>Eliminar</span>
                  </button>
                </div>
              </td>
            </tr>
            <tr v-if="!loadingStaff && staff.length === 0">
              <td colspan="6" class="px-gutter-md py-8 text-center font-body text-body-md text-light-on-surface-variant">
                No hay trabajadores registrados.
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- TAB 2: RECEPTIONIST DAILY SALES BAR CHART -->
      <div v-else-if="activeTab === 'RECEPTIONIST_SALES'" class="p-gutter-lg flex flex-col gap-gutter-md">
        <div class="flex items-center justify-between gap-gutter-md flex-wrap">
          <div class="flex items-center gap-gutter-sm flex-wrap">
            <label class="flex items-center gap-1.5">
              <span class="font-label text-label-sm text-light-on-surface-variant">Recepcionista:</span>
              <select
                v-model.number="selectedReceptionistId"
                class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                @change="fetchReceptionistSales"
              >
                <option v-for="r in receptionists" :key="r.id" :value="r.id">
                  {{ r.fullName }} (@{{ r.username }})
                </option>
              </select>
            </label>

            <label class="flex items-center gap-1.5">
              <span class="font-label text-label-sm text-light-on-surface-variant">Periodo:</span>
              <select
                v-model.number="salesDays"
                class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
                @change="fetchReceptionistSales"
              >
                <option :value="7">Últimos 7 días</option>
                <option :value="14">Últimos 14 días</option>
                <option :value="30">Últimos 30 días</option>
              </select>
            </label>
          </div>
        </div>

        <!-- Summary KPI Strip -->
        <div v-if="salesReport" class="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
          <div class="p-gutter-md rounded border border-light-outline-variant bg-light-surface-container-low">
            <div class="font-label text-label-sm text-light-on-surface-variant uppercase">Ventas Concretadas</div>
            <div class="font-display text-display-lg text-light-on-surface mt-1 tabular-nums">
              {{ salesReport.totalSalesCount }}
            </div>
            <div class="font-body text-body-sm text-light-on-surface-variant">
              Proformas aprobadas o cerradas ({{ salesReport.days }} días)
            </div>
          </div>

          <div class="p-gutter-md rounded border border-light-outline-variant bg-light-surface-container-low">
            <div class="font-label text-label-sm text-light-on-surface-variant uppercase">Monto Total Vendido</div>
            <div class="font-display text-display-lg text-light-primary mt-1 tabular-nums">
              S/ {{ salesReport.totalAmountSoles.toFixed(2) }}
            </div>
            <div class="font-body text-body-sm text-light-on-surface-variant">
              Incluye IGV 18%
            </div>
          </div>

          <div class="p-gutter-md rounded border border-light-outline-variant bg-light-surface-container-low">
            <div class="font-label text-label-sm text-light-on-surface-variant uppercase">Promedio Diario</div>
            <div class="font-display text-display-lg text-light-on-surface mt-1 tabular-nums">
              {{ avgDailySales.toFixed(1) }}
            </div>
            <div class="font-body text-body-sm text-light-on-surface-variant">
              Ventas por día en el periodo
            </div>
          </div>
        </div>

        <!-- Interactive Daily Bar Chart -->
        <div
          v-if="salesReport"
          data-testid="receptionist-sales-chart"
          class="p-gutter-lg rounded border border-light-outline-variant bg-light-surface-container-lowest flex flex-col gap-gutter-sm"
        >
          <div class="flex items-center justify-between flex-wrap gap-2">
            <h3 class="font-title text-title-md text-light-on-surface">
              Ventas por día — {{ salesReport.fullName }}
            </h3>
            <span class="font-body text-body-sm text-light-on-surface-variant">
              Pasa el cursor sobre cada barra para ver el monto exacto en Soles
            </span>
          </div>

          <div class="h-56 pt-6 flex items-end gap-1.5 border-b border-light-outline-variant">
            <div
              v-for="pt in salesReport.dailySeries"
              :key="pt.date"
              class="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1 group"
              :title="`${pt.date}: ${pt.salesCount} venta(s) • S/ ${pt.totalAmountSoles.toFixed(2)}`"
            >
              <span
                class="font-mono text-mono-sm tabular-nums"
                :class="pt.salesCount > 0 ? 'text-light-on-surface font-semibold' : 'text-light-on-surface-variant/50'"
              >
                {{ pt.salesCount }}
              </span>
              <div class="w-full max-w-[36px] flex-1 flex items-end">
                <div
                  class="w-full rounded-t-xs transition-all duration-200"
                  :class="
                    pt.salesCount > 0
                      ? 'bg-light-primary group-hover:opacity-85'
                      : 'bg-light-surface-container'
                  "
                  :style="{
                    height: pt.salesCount > 0 ? `${Math.max(12, Math.round((pt.salesCount / maxDailySalesCount) * 100))}%` : '4px',
                  }"
                ></div>
              </div>
              <span class="font-mono text-[10px] text-light-on-surface-variant truncate pb-1">
                {{ pt.label }}
              </span>
            </div>
          </div>
        </div>

        <div v-else-if="loadingSales" class="py-8 text-center font-body text-body-md text-light-on-surface-variant">
          Cargando ventas diarias...
        </div>
      </div>

      <!-- TAB 3: WAREHOUSE WORKERS PRODUCT REGISTRATION LOG -->
      <div v-else class="flex flex-col">
        <div
          class="px-gutter-md py-gutter-sm bg-light-surface-container-low border-b border-light-outline-variant flex items-center justify-between gap-gutter-sm flex-wrap"
        >
          <div class="flex items-center gap-gutter-sm flex-wrap">
            <label class="flex items-center gap-1.5">
              <span class="font-label text-label-sm text-light-on-surface-variant">Almacenero:</span>
              <select
                v-model="selectedWarehouseUsername"
                data-testid="warehouse-worker-filter"
                class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
              >
                <option value="ALL">Todos los responsables</option>
                <option v-for="w in warehouseWorkers" :key="w.id" :value="w.username">
                  {{ w.fullName }} (@{{ w.username }})
                </option>
              </select>
            </label>

            <input
              v-model="warehouseSearch"
              type="search"
              placeholder="Buscar por nombre, SKU, producto o proveedor..."
              class="h-8 w-72 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm"
            />
          </div>

          <span class="font-body text-body-sm text-light-on-surface-variant">
            Mostrando <strong>{{ filteredWarehouseLogs.length }}</strong> registro(s)
          </span>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full border-collapse text-left" data-testid="warehouse-activity-table">
            <thead class="bg-light-surface-container-low border-b border-light-outline-variant">
              <tr>
                <th class="px-gutter-md py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase">
                  Responsable (Almacén)
                </th>
                <th class="px-gutter-sm py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase">
                  Producto Registrado
                </th>
                <th class="px-gutter-sm py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase text-right">
                  Ingreso
                </th>
                <th class="px-gutter-sm py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase text-right">
                  Stock Resultante
                </th>
                <th class="px-gutter-sm py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase">
                  Proveedor / Documento
                </th>
                <th class="px-gutter-md py-2.5 font-label text-label-sm text-light-on-surface-variant uppercase text-right">
                  Fecha y Hora
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-light-outline-variant">
              <tr
                v-for="row in filteredWarehouseLogs"
                :key="row.movementId"
                class="hover:bg-light-surface-container-low"
              >
                <td class="px-gutter-md py-2.5">
                  <div class="font-title text-title-sm text-light-on-surface">{{ row.workerFullName }}</div>
                  <div class="font-mono text-mono-sm text-light-on-surface-variant">@{{ row.performedBy }}</div>
                </td>
                <td class="px-gutter-sm py-2.5">
                  <div class="font-title text-title-sm text-light-on-surface">{{ row.partName }}</div>
                  <div class="font-mono text-mono-sm text-light-on-surface-variant">{{ row.sku }}</div>
                </td>
                <td class="px-gutter-sm py-2.5 text-right font-mono text-mono-md text-success font-semibold tabular-nums">
                  +{{ row.quantityDelta }} u.
                </td>
                <td class="px-gutter-sm py-2.5 text-right font-mono text-mono-md tabular-nums">
                  {{ row.stockAfter }} u.
                </td>
                <td class="px-gutter-sm py-2.5 font-body text-body-sm text-light-on-surface-variant">
                  <div>{{ row.supplierName || 'Sin proveedor' }}</div>
                  <div v-if="row.referenceDoc" class="font-mono text-mono-sm">{{ row.referenceDoc }}</div>
                </td>
                <td class="px-gutter-md py-2.5 text-right font-mono text-mono-sm text-light-on-surface-variant">
                  {{ formatDateTimeLima(row.createdAt) }}
                </td>
              </tr>
              <tr v-if="!loadingWarehouse && filteredWarehouseLogs.length === 0">
                <td colspan="6" class="px-gutter-md py-8 text-center font-body text-body-md text-light-on-surface-variant">
                  Aún no hay ingresos de stock registrados para este filtro. Cuando un almacenero registre compras en
                  <strong>Inventario &amp; ML</strong>, aparecerán aquí con su nombre.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- Create Worker Modal -->
    <div
      v-if="createModalOpen"
      data-testid="create-staff-modal"
      role="dialog"
      aria-modal="true"
      class="fixed inset-0 z-50 bg-light-on-surface/50 flex items-center justify-center p-gutter-md"
    >
      <form
        class="w-full max-w-md bg-light-surface-container-lowest border border-light-outline-variant rounded shadow-xl overflow-hidden"
        @submit.prevent="submitCreateStaff"
      >
        <header
          class="px-gutter-lg py-gutter-md bg-light-surface-container-low border-b border-light-outline-variant flex items-center justify-between"
        >
          <h3 class="font-headline text-headline-md text-light-on-surface">Nuevo Trabajador</h3>
          <button
            type="button"
            class="w-7 h-7 rounded-xs text-light-on-surface-variant hover:bg-light-surface-container inline-flex items-center justify-center"
            @click="createModalOpen = false"
          >
            <span class="material-symbols-outlined text-[18px]">close</span>
          </button>
        </header>

        <div class="p-gutter-lg flex flex-col gap-gutter-sm">
          <div
            v-if="createError"
            class="p-gutter-sm rounded-sm bg-light-error-container text-light-on-error-container font-body text-body-sm"
          >
            {{ createError }}
          </div>

          <label class="flex flex-col gap-1">
            <span class="font-label text-label-sm">Rol del Trabajador *</span>
            <select
              v-model="newRole"
              class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-md"
              @change="handleRoleChange"
            >
              <option value="RECEPCIONISTA">Recepcionista (Mostrador POS)</option>
              <option value="ALMACEN">Almacenero (Control de Stock)</option>
            </select>
          </label>

          <label class="flex flex-col gap-1">
            <span class="font-label text-label-sm">Nombre Completo *</span>
            <input
              v-model="newFullName"
              required
              placeholder="Ej. Ana Torres Quispe"
              class="h-8 px-2.5 rounded-sm border border-light-outline-variant font-body text-body-md"
            />
          </label>

          <div class="grid grid-cols-2 gap-gutter-xs">
            <label class="flex flex-col gap-1">
              <span class="font-label text-label-sm">Usuario *</span>
              <input
                v-model="newUsername"
                required
                minlength="3"
                placeholder="Ej. anatorres"
                class="h-8 px-2.5 rounded-sm border border-light-outline-variant font-mono text-mono-md"
              />
            </label>
            <label class="flex flex-col gap-1">
              <span class="font-label text-label-sm">Contraseña *</span>
              <input
                v-model="newPassword"
                type="password"
                required
                minlength="6"
                placeholder="Mín. 6 caracteres"
                class="h-8 px-2.5 rounded-sm border border-light-outline-variant font-mono text-mono-md"
              />
            </label>
          </div>

          <label class="flex flex-col gap-1">
            <span class="font-label text-label-sm">Estación / Área *</span>
            <input
              v-model="newStationLabel"
              required
              placeholder="Ej. Caja 03 / Almacén 02"
              class="h-8 px-2.5 rounded-sm border border-light-outline-variant font-body text-body-md"
            />
          </label>
        </div>

        <footer
          class="px-gutter-lg py-gutter-sm bg-light-surface-container-low border-t border-light-outline-variant flex justify-end gap-gutter-sm"
        >
          <button
            type="button"
            class="h-8 px-gutter-md rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md"
            @click="createModalOpen = false"
          >
            Cancelar
          </button>
          <button
            type="submit"
            :disabled="creating"
            class="h-8 px-gutter-lg rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
          >
            {{ creating ? 'Creando...' : 'Crear Trabajador' }}
          </button>
        </footer>
      </form>
    </div>

    <!-- Delete Confirmation Modal -->
    <div
      v-if="deletingTarget"
      data-testid="delete-staff-modal"
      role="dialog"
      aria-modal="true"
      class="fixed inset-0 z-50 bg-light-on-surface/50 flex items-center justify-center p-gutter-md"
    >
      <div
        class="w-full max-w-md bg-light-surface-container-lowest border border-light-outline-variant rounded shadow-xl overflow-hidden"
      >
        <div
          class="px-gutter-lg py-gutter-md bg-light-error-container text-light-on-error-container border-b border-light-outline-variant flex items-center gap-2"
        >
          <span class="material-symbols-outlined text-[20px]">person_remove</span>
          <h3 class="font-title text-title-md">Eliminar Trabajador</h3>
        </div>
        <div class="p-gutter-lg font-body text-body-md text-light-on-surface">
          ¿Seguro que deseas eliminar a <strong>{{ deletingTarget.fullName }}</strong>
          (<code>@{{ deletingTarget.username }}</code> — {{ deletingTarget.role }})? Ya no podrá iniciar sesión en el
          sistema.
        </div>
        <div
          class="px-gutter-lg py-gutter-sm bg-light-surface-container-low border-t border-light-outline-variant flex justify-end gap-gutter-sm"
        >
          <button
            type="button"
            class="h-8 px-gutter-md rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md"
            @click="deletingTarget = null"
          >
            Cancelar
          </button>
          <button
            type="button"
            data-testid="confirm-delete-staff-btn"
            :disabled="deleting"
            class="h-8 px-gutter-lg rounded-sm bg-light-error text-light-on-error font-label text-label-md hover:opacity-90 disabled:opacity-50"
            @click="confirmDeleteStaff"
          >
            {{ deleting ? 'Eliminando...' : 'Sí, eliminar' }}
          </button>
        </div>
      </div>
    </div>
  </main>
</template>
