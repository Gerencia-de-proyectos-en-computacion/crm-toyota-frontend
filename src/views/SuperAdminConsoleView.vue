<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type {
  PlatformTenantsDashboardResponse,
  SubscriptionPlan,
  TenantStatus,
  TenantSummaryItem,
} from '@/types/crm'
import { api, extractErrorMessage } from '@/services/api'
import { useToastStore } from '@/stores/toast'
import TenantProvisionModal from '@/components/TenantProvisionModal.vue'

const toast = useToastStore()

const dashboard = ref<PlatformTenantsDashboardResponse>({
  activeCount: 0,
  proCount: 0,
  basicCount: 0,
  suspendedCount: 0,
  tenants: [],
})
const loading = ref(false)
const searchQuery = ref('')
const planFilter = ref<'ALL' | SubscriptionPlan>('ALL')
const statusFilter = ref<'ALL' | TenantStatus>('ALL')

const modalOpen = ref(false)
const editingTenant = ref<TenantSummaryItem | null>(null)

const resetTarget = ref<TenantSummaryItem | null>(null)
const resetPasswordValue = ref('')
const resetting = ref(false)

const filteredTenants = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return dashboard.value.tenants.filter((t) => {
    const planOk = planFilter.value === 'ALL' || t.subscriptionPlan === planFilter.value
    const statusOk = statusFilter.value === 'ALL' || t.status === statusFilter.value
    const textOk =
      !q ||
      t.businessName.toLowerCase().includes(q) ||
      t.ruc.toLowerCase().includes(q) ||
      t.adminFullName.toLowerCase().includes(q) ||
      t.adminUsername.toLowerCase().includes(q)
    return planOk && statusOk && textOk
  })
})

async function fetchDashboard() {
  loading.value = true
  try {
    const { data } = await api.get<PlatformTenantsDashboardResponse>('/api/v1/platform/tenants')
    dashboard.value = data
  } catch (err) {
    toast.show(extractErrorMessage(err, 'Error consultando talleres de la plataforma'), 'error')
  } finally {
    loading.value = false
  }
}

function openCreateModal() {
  editingTenant.value = null
  modalOpen.value = true
}

function openEditModal(tenant: TenantSummaryItem) {
  editingTenant.value = tenant
  modalOpen.value = true
}

function openResetPasswordModal(tenant: TenantSummaryItem) {
  resetTarget.value = tenant
  const suffix = Math.floor(1000 + Math.random() * 9000)
  resetPasswordValue.value = `Toyo#${suffix}Adm!`
}

async function submitResetPassword() {
  if (!resetTarget.value) return
  resetting.value = true
  try {
    await api.post(`/api/v1/platform/tenants/${resetTarget.value.id}/reset-admin-password`, {
      newPassword: resetPasswordValue.value,
    })
    toast.show(`Clave reseteada para @${resetTarget.value.adminUsername}`)
    resetTarget.value = null
  } catch (err) {
    toast.show(extractErrorMessage(err, 'No se pudo resetear la clave'), 'error')
  } finally {
    resetting.value = false
  }
}

async function toggleStatus(tenant: TenantSummaryItem) {
  const nextStatus: TenantStatus = tenant.status === 'ACTIVO' ? 'SUSPENDIDO' : 'ACTIVO'
  try {
    await api.patch(`/api/v1/platform/tenants/${tenant.id}/status`, { status: nextStatus })
    toast.show(
      nextStatus === 'SUSPENDIDO'
        ? `${tenant.businessName} suspendido`
        : `${tenant.businessName} reactivado`,
      nextStatus === 'SUSPENDIDO' ? 'info' : 'success',
    )
    await fetchDashboard()
  } catch (err) {
    toast.show(extractErrorMessage(err, 'No se pudo actualizar el estado del taller'), 'error')
  }
}

onMounted(() => {
  fetchDashboard()
})
</script>

<template>
  <main class="p-gutter-md flex flex-col gap-gutter-md">
    <!-- 1. Page Header Strip (Stitch Parity) -->
    <section
      aria-label="Cabecera Multi-Tenant"
      class="bg-light-surface-container-lowest border border-light-outline-variant rounded px-gutter-lg py-gutter-sm flex items-center justify-between gap-gutter-md flex-wrap"
    >
      <div>
        <h2 class="font-headline text-headline-lg text-light-on-surface">
          Gestión de Talleres Suscritos (Multi-Tenant)
        </h2>
        <p class="font-body text-body-sm text-light-on-surface-variant">
          Crea nuevos talleres automotrices Toyota, asigna su cuenta administradora y controla suscripciones activas
        </p>
      </div>

      <button
        type="button"
        data-testid="button-new-tenant"
        class="inline-flex items-center gap-1.5 h-9 px-gutter-lg rounded-sm bg-light-primary text-light-on-primary font-label text-label-lg hover:opacity-90 shrink-0"
        @click="openCreateModal"
      >
        <span class="material-symbols-outlined text-[18px]" aria-hidden="true">add_business</span>
        <span>+ Nuevo Taller</span>
      </button>
    </section>

    <!-- 2. Compact KPI Row (4 equal cards) -->
    <section
      aria-label="Resumen de suscripciones"
      class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md items-stretch"
    >
      <article
        class="h-full bg-light-surface-container-lowest border border-light-outline-variant rounded p-gutter-md flex flex-col justify-between gap-gutter-xs"
      >
        <span class="font-label text-label-md text-light-on-surface-variant">Talleres Activos</span>
        <div class="flex items-baseline justify-between">
          <span data-testid="kpi-active-tenants" class="font-display text-display-lg tabular-nums text-light-on-surface">
            {{ dashboard.activeCount }}
          </span>
          <span class="px-2 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
            En línea
          </span>
        </div>
      </article>

      <article
        class="h-full bg-light-surface-container-lowest border border-light-outline-variant rounded p-gutter-md flex flex-col justify-between gap-gutter-xs"
      >
        <span class="font-label text-label-md text-light-on-surface-variant">Plan Pro (con ML)</span>
        <div class="flex items-baseline justify-between">
          <span data-testid="kpi-pro-tenants" class="font-display text-display-lg tabular-nums text-light-primary">
            {{ dashboard.proCount }}
          </span>
          <span class="font-mono text-mono-sm text-light-on-surface-variant">S/ 290/mes c/u</span>
        </div>
      </article>

      <article
        class="h-full bg-light-surface-container-lowest border border-light-outline-variant rounded p-gutter-md flex flex-col justify-between gap-gutter-xs"
      >
        <span class="font-label text-label-md text-light-on-surface-variant">Plan Básico</span>
        <div class="flex items-baseline justify-between">
          <span data-testid="kpi-basic-tenants" class="font-display text-display-lg tabular-nums text-light-on-surface">
            {{ dashboard.basicCount }}
          </span>
          <span class="font-mono text-mono-sm text-light-on-surface-variant">S/ 140/mes c/u</span>
        </div>
      </article>

      <article
        class="h-full bg-light-surface-container-lowest border border-light-outline-variant rounded p-gutter-md flex flex-col justify-between gap-gutter-xs"
      >
        <span class="font-label text-label-md text-light-on-surface-variant">Talleres Suspendidos</span>
        <div class="flex items-baseline justify-between">
          <span
            data-testid="kpi-suspended-tenants"
            class="font-display text-display-lg tabular-nums text-light-on-surface"
          >
            {{ dashboard.suspendedCount }}
          </span>
          <span class="font-body text-body-sm text-light-on-surface-variant">
            {{ dashboard.suspendedCount === 0 ? 'Sin morosidad' : 'Acceso bloqueado' }}
          </span>
        </div>
      </article>
    </section>

    <!-- 3. Filter Bar + Dense Data Table ("Talleres Registrados") -->
    <section
      aria-labelledby="tenants-table-title"
      class="bg-light-surface-container-lowest border border-light-outline-variant rounded flex flex-col overflow-hidden"
    >
      <div
        class="px-gutter-md py-gutter-sm border-b border-light-outline-variant bg-light-surface-container-low flex items-center justify-between gap-gutter-md flex-wrap"
      >
        <h3 id="tenants-table-title" class="font-title text-title-sm text-light-on-surface">
          Talleres Registrados ({{ filteredTenants.length }})
        </h3>

        <div class="flex items-center gap-gutter-sm flex-wrap">
          <label class="relative flex items-center w-64">
            <span class="sr-only">Buscar taller, RUC o administrador</span>
            <span
              class="material-symbols-outlined text-[16px] text-light-on-surface-variant absolute left-2.5 pointer-events-none"
              aria-hidden="true"
            >
              search
            </span>
            <input
              id="tenant-search"
              v-model="searchQuery"
              type="search"
              placeholder="Buscar taller, RUC o administrador..."
              class="w-full h-8 pl-8 pr-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm text-light-on-surface placeholder:text-light-on-surface-variant focus:border-light-primary focus:ring-1 focus:ring-light-primary"
            />
          </label>

          <select
            id="plan-filter"
            v-model="planFilter"
            aria-label="Filtrar por plan"
            class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
          >
            <option value="ALL">Todos los planes</option>
            <option value="PRO">Plan Pro ML</option>
            <option value="BASICO">Plan Básico</option>
          </select>

          <select
            id="status-filter"
            v-model="statusFilter"
            aria-label="Filtrar por estado"
            class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
          >
            <option value="ALL">Todos</option>
            <option value="ACTIVO">Activo</option>
            <option value="SUSPENDIDO">Suspendido</option>
          </select>
        </div>
      </div>

      <div class="pos-scroll overflow-y-auto max-h-[430px]">
        <table class="w-full border-collapse text-left table-fixed">
          <thead class="sticky top-0 z-10 bg-light-surface-container-low border-b border-light-outline-variant">
            <tr>
              <th scope="col" class="w-[21%] px-gutter-sm py-2 font-label text-label-sm text-light-on-surface-variant uppercase">
                Taller &amp; RUC
              </th>
              <th scope="col" class="w-[18%] px-gutter-sm py-2 font-label text-label-sm text-light-on-surface-variant uppercase">
                Administrador Asignado
              </th>
              <th scope="col" class="w-[12%] px-gutter-sm py-2 font-label text-label-sm text-light-on-surface-variant uppercase">
                Plan Suscripción
              </th>
              <th scope="col" class="w-[16%] px-gutter-sm py-2 font-label text-label-sm text-light-on-surface-variant uppercase">
                Usuarios / Actividad
              </th>
              <th scope="col" class="w-[10%] px-gutter-sm py-2 font-label text-label-sm text-light-on-surface-variant uppercase text-center">
                Estado
              </th>
              <th scope="col" class="w-[23%] px-gutter-sm py-2 font-label text-label-sm text-light-on-surface-variant uppercase text-right">
                Acciones
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-light-outline-variant">
            <tr
              v-for="t in filteredTenants"
              :key="t.id"
              data-testid="tenant-row"
              class="hover:bg-light-surface-container-low transition-colors"
            >
              <td class="px-gutter-sm py-2 align-middle">
                <div class="font-title text-title-sm text-light-on-surface truncate">{{ t.businessName }}</div>
                <div class="font-mono text-mono-sm text-light-on-surface-variant">RUC {{ t.ruc }}</div>
              </td>
              <td class="px-gutter-sm py-2 align-middle">
                <div class="font-body text-body-md text-light-on-surface truncate">{{ t.adminFullName }}</div>
                <div class="font-mono text-mono-sm text-light-on-surface-variant">@{{ t.adminUsername }}</div>
              </td>
              <td class="px-gutter-sm py-2 align-middle">
                <span
                  class="inline-flex items-center px-2 py-0.5 rounded-full font-label text-label-sm"
                  :class="
                    t.subscriptionPlan === 'PRO'
                      ? 'bg-light-primary-container text-light-on-primary-container'
                      : 'bg-light-secondary-container text-light-on-secondary-container'
                  "
                >
                  {{ t.subscriptionPlan === 'PRO' ? 'PRO + ML' : 'BÁSICO' }}
                </span>
              </td>
              <td class="px-gutter-sm py-2 align-middle font-body text-body-sm text-light-on-surface-variant tabular-nums">
                {{ t.userCount }} usuario(s) • {{ t.quoteCount }} proforma(s)
              </td>
              <td class="px-gutter-sm py-2 align-middle text-center">
                <span
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-label text-label-sm"
                  :class="
                    t.status === 'ACTIVO'
                      ? 'bg-success-container text-on-success-container'
                      : 'bg-light-error-container text-light-on-error-container'
                  "
                >
                  {{ t.status }}
                </span>
              </td>
              <td class="px-gutter-sm py-2 align-middle text-right">
                <div class="inline-flex items-center justify-end gap-1">
                  <button
                    type="button"
                    class="h-7 px-2 rounded-xs border border-light-outline-variant text-light-on-surface font-label text-label-sm hover:bg-light-surface-container"
                    @click="openEditModal(t)"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    class="h-7 px-2 rounded-xs border border-light-outline-variant text-light-on-surface-variant font-label text-label-sm hover:bg-light-surface-container whitespace-nowrap"
                    @click="openResetPasswordModal(t)"
                  >
                    Resetear clave
                  </button>
                  <button
                    type="button"
                    data-testid="toggle-tenant-status-btn"
                    class="h-7 px-2 rounded-xs border border-light-outline-variant font-label text-label-sm"
                    :class="
                      t.status === 'ACTIVO'
                        ? 'text-light-error hover:bg-light-error-container'
                        : 'text-success hover:bg-success-container'
                    "
                    @click="toggleStatus(t)"
                  >
                    {{ t.status === 'ACTIVO' ? 'Suspender' : 'Activar' }}
                  </button>
                </div>
              </td>
            </tr>
            <tr v-if="!loading && filteredTenants.length === 0">
              <td colspan="6" class="px-gutter-md py-8 text-center font-body text-body-md text-light-on-surface-variant">
                No se encontraron talleres para el filtro actual.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <TenantProvisionModal
      :open="modalOpen"
      :editing-tenant="editingTenant"
      @close="modalOpen = false"
      @saved="fetchDashboard"
    />

    <!-- Reset Admin Password Modal -->
    <div
      v-if="resetTarget"
      role="dialog"
      aria-modal="true"
      class="fixed inset-0 z-50 bg-light-on-surface/50 flex items-center justify-center p-gutter-md"
    >
      <form
        class="w-full max-w-md bg-light-surface-container-lowest border border-light-outline-variant rounded shadow-xl overflow-hidden"
        @submit.prevent="submitResetPassword"
      >
        <header
          class="px-gutter-lg py-gutter-md bg-light-surface-container-low border-b border-light-outline-variant flex items-center justify-between"
        >
          <h3 class="font-title text-title-md text-light-on-surface">
            Resetear clave de @{{ resetTarget.adminUsername }}
          </h3>
          <button
            type="button"
            class="w-7 h-7 rounded-xs text-light-on-surface-variant hover:bg-light-surface-container inline-flex items-center justify-center"
            @click="resetTarget = null"
          >
            <span class="material-symbols-outlined text-[18px]">close</span>
          </button>
        </header>
        <div class="p-gutter-lg flex flex-col gap-gutter-sm">
          <p class="font-body text-body-sm text-light-on-surface-variant">
            Taller: <strong>{{ resetTarget.businessName }}</strong> (RUC {{ resetTarget.ruc }})
          </p>
          <label class="flex flex-col gap-1">
            <span class="font-label text-label-sm">Nueva contraseña (mín. 6 caracteres) *</span>
            <input
              v-model="resetPasswordValue"
              type="text"
              required
              minlength="6"
              class="h-8 px-2.5 rounded-sm border border-light-outline-variant font-mono text-mono-md"
            />
          </label>
        </div>
        <footer
          class="px-gutter-lg py-gutter-sm bg-light-surface-container-low border-t border-light-outline-variant flex justify-end gap-gutter-sm"
        >
          <button
            type="button"
            class="h-8 px-gutter-md rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md"
            @click="resetTarget = null"
          >
            Cancelar
          </button>
          <button
            type="submit"
            :disabled="resetting"
            class="h-8 px-gutter-lg rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
          >
            {{ resetting ? 'Actualizando...' : 'Guardar Nueva Clave' }}
          </button>
        </footer>
      </form>
    </div>
  </main>
</template>
