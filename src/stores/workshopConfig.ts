import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { WorkshopSettings } from '@/types/crm'
import { api } from '@/services/api'
import { useAuthStore } from '@/stores/auth'

const PLACEHOLDER_NAME = '[Nombre del Taller Automotriz]'

function createDefaultSettings(): WorkshopSettings {
  return {
    businessName: 'CRM-TOYOTA',
    slogan: 'Servicio Técnico y Repuestos Especializados Toyota',
    ruc: '20000000001',
    address: 'Av. Angamos Este 1840, Surquillo — Lima, Perú',
    phone: '+51 999 888 777',
    email: 'mostrador@tallertecnicotoyota.pe',
    currencySymbol: 'S/',
    quoteValidityDays: 7,
    updatedAt: new Date().toISOString(),
  }
}

export const useWorkshopConfigStore = defineStore('workshopConfig', () => {
  const settings = ref<WorkshopSettings>(createDefaultSettings())

  function resetToDefault() {
    settings.value = createDefaultSettings()
  }

  function applyTenantName(name?: string | null) {
    if (name && name.trim() && name.trim() !== PLACEHOLDER_NAME) {
      settings.value = {
        ...settings.value,
        businessName: name.trim(),
      }
    }
  }

  async function fetchSettings() {
    const auth = useAuthStore()
    if (!auth.isAuthenticated || auth.isSuperAdmin) {
      resetToDefault()
      return
    }
    applyTenantName(auth.session?.tenantName)
    try {
      const { data } = await api.get<WorkshopSettings>('/api/v1/workshop-settings')
      const resolvedName =
        data.businessName && data.businessName !== PLACEHOLDER_NAME
          ? data.businessName
          : auth.session?.tenantName || data.businessName
      settings.value = {
        ...data,
        businessName: resolvedName,
      }
    } catch {
      // Mantiene el tenantName de la sesión autenticada si falla la red
    }
  }

  async function updateSettings(payload: {
    businessName: string
    slogan: string
    ruc: string
    address: string
    phone: string
    email: string | null
    quoteValidityDays: number
  }) {
    const { data } = await api.put<WorkshopSettings>('/api/v1/workshop-settings', payload)
    settings.value = data
    const auth = useAuthStore()
    if (auth.session && !auth.isSuperAdmin && data.businessName) {
      auth.setSession({
        ...auth.session,
        tenantName: data.businessName,
      })
    }
    return data
  }

  return { settings, resetToDefault, applyTenantName, fetchSettings, updateSettings }
})
