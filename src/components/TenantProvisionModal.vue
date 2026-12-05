<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { SubscriptionPlan, TenantSummaryItem } from '@/types/crm'
import { api, extractErrorMessage } from '@/services/api'
import { useToastStore } from '@/stores/toast'

const props = defineProps<{
  open: boolean
  editingTenant?: TenantSummaryItem | null
}>()

const emit = defineEmits<{
  close: []
  saved: [tenant: TenantSummaryItem]
}>()

const toast = useToastStore()
const busy = ref(false)
const errorText = ref('')

const businessName = ref('')
const ruc = ref('')
const phone = ref('')
const address = ref('')
const email = ref('')
const subscriptionPlan = ref<SubscriptionPlan>('PRO')

const adminFullName = ref('')
const adminUsername = ref('')
const adminPassword = ref('')
const adminStationLabel = ref('Dirección General')

const isEditing = computed(() => Boolean(props.editingTenant))

watch(
  () => [props.open, props.editingTenant] as const,
  ([isOpen, tenant]) => {
    if (!isOpen) return
    errorText.value = ''
    if (tenant) {
      businessName.value = tenant.businessName
      ruc.value = tenant.ruc
      phone.value = tenant.phone
      address.value = tenant.address
      email.value = tenant.email ?? ''
      subscriptionPlan.value = tenant.subscriptionPlan
      adminFullName.value = tenant.adminFullName
      adminUsername.value = tenant.adminUsername
      adminPassword.value = ''
      adminStationLabel.value = 'Dirección General'
    } else {
      businessName.value = ''
      ruc.value = ''
      phone.value = ''
      address.value = ''
      email.value = ''
      subscriptionPlan.value = 'PRO'
      adminFullName.value = ''
      adminUsername.value = ''
      adminPassword.value = generateSecureSeedPassword()
      adminStationLabel.value = 'Dirección General'
    }
  },
  { immediate: true },
)

function generateSecureSeedPassword(): string {
  const num = Math.floor(1000 + Math.random() * 9000)
  return `Toyo#${num}Adm!`
}

function regeneratePassword() {
  adminPassword.value = generateSecureSeedPassword()
}

async function submitForm() {
  errorText.value = ''
  busy.value = true
  try {
    if (isEditing.value && props.editingTenant) {
      const { data } = await api.put<TenantSummaryItem>(
        `/api/v1/platform/tenants/${props.editingTenant.id}`,
        {
          businessName: businessName.value.trim(),
          ruc: ruc.value.trim(),
          phone: phone.value.trim(),
          address: address.value.trim(),
          email: email.value.trim() || null,
          subscriptionPlan: subscriptionPlan.value,
        },
      )
      toast.show(`Taller ${data.businessName} actualizado correctamente`)
      emit('saved', data)
      emit('close')
    } else {
      const { data } = await api.post<TenantSummaryItem>('/api/v1/platform/tenants', {
        businessName: businessName.value.trim(),
        ruc: ruc.value.trim(),
        phone: phone.value.trim(),
        address: address.value.trim(),
        email: email.value.trim() || null,
        subscriptionPlan: subscriptionPlan.value,
        adminFullName: adminFullName.value.trim(),
        adminUsername: adminUsername.value.trim().replace(/^@/, ''),
        adminPassword: adminPassword.value,
        adminStationLabel: adminStationLabel.value.trim() || 'Dirección General',
      })
      toast.show(`Taller ${data.businessName} y cuenta @${data.adminUsername} creados`)
      emit('saved', data)
      emit('close')
    }
  } catch (err) {
    errorText.value = extractErrorMessage(err, 'Verifique los campos obligatorios del taller.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div
    v-if="open"
    data-testid="tenant-provision-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="modal-new-tenant-title"
    class="fixed inset-0 z-50 bg-light-on-surface/50 flex items-center justify-center p-gutter-lg"
  >
    <form
      class="w-full max-w-3xl bg-light-surface-container-lowest border border-light-outline-variant rounded shadow-lg overflow-hidden"
      @submit.prevent="submitForm"
    >
      <header
        class="px-gutter-lg py-gutter-md border-b border-light-outline-variant bg-light-surface-container-low flex items-center justify-between"
      >
        <div class="flex items-center gap-gutter-sm">
          <span class="material-symbols-outlined text-[22px] text-light-primary" aria-hidden="true">
            add_business
          </span>
          <h3 id="modal-new-tenant-title" class="font-headline text-headline-md text-light-on-surface">
            {{ isEditing ? 'Editar Taller y Suscripción' : 'Registrar Nuevo Taller y Cuenta Admin' }}
          </h3>
        </div>
        <button
          type="button"
          aria-label="Cerrar"
          class="w-7 h-7 rounded-xs text-light-on-surface-variant hover:bg-light-surface-container inline-flex items-center justify-center"
          @click="emit('close')"
        >
          <span class="material-symbols-outlined text-[18px]">close</span>
        </button>
      </header>

      <div class="p-gutter-lg grid grid-cols-1 md:grid-cols-2 gap-gutter-lg">
        <div
          v-if="errorText"
          class="md:col-span-2 p-gutter-sm rounded-sm bg-light-error-container text-light-on-error-container font-body text-body-sm"
        >
          {{ errorText }}
        </div>

        <!-- Left column: 1. Datos del Taller (Tenant) -->
        <div class="flex flex-col gap-gutter-sm">
          <h4 class="font-title text-title-sm text-light-on-surface pb-gutter-xs border-b border-light-outline-variant">
            1. Datos del Taller (Tenant)
          </h4>
          <label class="flex flex-col gap-1">
            <span class="font-label text-label-sm text-light-on-surface">Nombre Comercial *</span>
            <input
              id="tenant-business-name"
              v-model="businessName"
              type="text"
              required
              placeholder="Ej. Lima Sur Toyota Service SAC"
              class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
            />
          </label>
          <div class="grid grid-cols-2 gap-gutter-sm">
            <label class="flex flex-col gap-1">
              <span class="font-label text-label-sm text-light-on-surface">RUC (11 dígitos) *</span>
              <input
                id="tenant-ruc"
                v-model="ruc"
                type="text"
                maxlength="11"
                required
                placeholder="20601234567"
                class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
            </label>
            <label class="flex flex-col gap-1">
              <span class="font-label text-label-sm text-light-on-surface">Teléfono *</span>
              <input
                id="tenant-phone"
                v-model="phone"
                type="tel"
                required
                placeholder="+51 987 654 321"
                class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
            </label>
          </div>
          <label class="flex flex-col gap-1">
            <span class="font-label text-label-sm text-light-on-surface">Dirección *</span>
            <input
              id="tenant-address"
              v-model="address"
              type="text"
              required
              placeholder="Av. Tomás Marsano 2140, Surquillo"
              class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
            />
          </label>
          <label class="flex flex-col gap-1">
            <span class="font-label text-label-sm text-light-on-surface">Plan de Suscripción *</span>
            <select
              id="tenant-plan"
              v-model="subscriptionPlan"
              class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
            >
              <option value="PRO">Plan Pro + ML (S/ 290.00 / mes)</option>
              <option value="BASICO">Plan Básico (S/ 140.00 / mes)</option>
            </select>
          </label>
        </div>

        <!-- Right column: 2. Cuenta Maestra del Administrador -->
        <div class="flex flex-col gap-gutter-sm">
          <h4 class="font-title text-title-sm text-light-on-surface pb-gutter-xs border-b border-light-outline-variant">
            2. Cuenta Maestra del Administrador
          </h4>
          <label class="flex flex-col gap-1">
            <span class="font-label text-label-sm text-light-on-surface">Nombre Completo del Dueño / Admin *</span>
            <input
              id="tenant-admin-fullname"
              v-model="adminFullName"
              type="text"
              :readonly="isEditing"
              :required="!isEditing"
              placeholder="Ej. Luis Alberto Paredes"
              class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-body text-body-sm text-light-on-surface read-only:bg-light-surface-container-low read-only:text-light-on-surface-variant"
            />
          </label>
          <label class="flex flex-col gap-1">
            <span class="font-label text-label-sm text-light-on-surface">Usuario de acceso *</span>
            <input
              id="tenant-admin-username"
              v-model="adminUsername"
              type="text"
              :readonly="isEditing"
              :required="!isEditing"
              placeholder="lparedes"
              class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm text-light-on-surface read-only:bg-light-surface-container-low read-only:text-light-on-surface-variant"
            />
          </label>
          <div v-if="!isEditing" class="flex flex-col gap-1">
            <span class="font-label text-label-sm text-light-on-surface">Contraseña inicial *</span>
            <div class="flex items-center gap-1.5">
              <input
                id="tenant-admin-password"
                v-model="adminPassword"
                type="text"
                required
                minlength="6"
                class="flex-1 h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-mono-sm text-light-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
              <button
                type="button"
                title="Generar contraseña"
                aria-label="Generar contraseña"
                class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container inline-flex items-center justify-center"
                @click="regeneratePassword"
              >
                <span class="material-symbols-outlined text-[16px]" aria-hidden="true">key</span>
              </button>
            </div>
          </div>
          <label class="flex flex-col gap-1">
            <span class="font-label text-label-sm text-light-on-surface">Estación</span>
            <input
              v-model="adminStationLabel"
              type="text"
              :readonly="isEditing"
              class="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-low font-body text-body-sm text-light-on-surface-variant"
            />
          </label>
        </div>
      </div>

      <footer
        class="px-gutter-lg py-gutter-sm border-t border-light-outline-variant bg-light-surface-container-low flex justify-end gap-gutter-sm"
      >
        <button
          type="button"
          class="h-9 px-gutter-md rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md hover:bg-light-surface-container"
          @click="emit('close')"
        >
          Cancelar
        </button>
        <button
          type="submit"
          data-testid="submit-tenant-btn"
          :disabled="busy"
          class="h-9 px-gutter-lg rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
        >
          {{
            busy
              ? 'Guardando...'
              : isEditing
                ? 'Guardar Cambios'
                : 'Crear Taller y Cuenta Admin'
          }}
        </button>
      </footer>
    </form>
  </div>
</template>
