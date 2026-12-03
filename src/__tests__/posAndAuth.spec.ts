import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { useQuoteDraftStore } from '@/stores/quoteDraft'
import { useAuthStore } from '@/stores/auth'
import { api } from '@/services/api'
import PosCounterView from '@/views/PosCounterView.vue'
import QuotesManagementView from '@/views/QuotesManagementView.vue'
import CustomersVehiclesView from '@/views/CustomersVehiclesView.vue'
import StaffManagementView from '@/views/StaffManagementView.vue'
import SuperAdminConsoleView from '@/views/SuperAdminConsoleView.vue'
import CustomerVehicleQuickModal from '@/components/CustomerVehicleQuickModal.vue'
import StockConflictModal from '@/components/StockConflictModal.vue'
import RejectQuoteModal from '@/components/RejectQuoteModal.vue'
import PartPriceModal from '@/components/PartPriceModal.vue'
import { matchesCustomerType, normalizeCustomerName } from '@/utils/customers'
import { resolvePartImage } from '@/utils/partImages'
import type { MaintenanceKit } from '@/types/crm'

describe('CRM-TOYOTA Frontend Mostrador & Modales Stitch', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('permite ingresar mano de obra manual >= 0, bloquea negativos y la incluye en totales', () => {
    const draft = useQuoteDraftStore()
    const oil = { id: 5, sku: 'TOY-OIL-530', name: 'Aceite', brand: 'TOYOTA_OEM', salePriceIgv: 165 }
    draft.addPart(oil)
    expect(draft.manualLaborAmount).toBe(0)
    expect(draft.finalTotalIgv).toBe(165)

    // Negativos se normalizan a 0
    draft.setManualLaborAmount(-50)
    expect(draft.manualLaborAmount).toBe(0)
    expect(draft.finalTotalIgv).toBe(165)

    // Monto manual positivo se suma al bruto inc. IGV
    draft.setManualLaborAmount(80)
    expect(draft.manualLaborAmount).toBe(80)
    expect(draft.grossTotalIgv).toBe(245)
    expect(draft.finalTotalIgv).toBe(245)
  })

  it('oculta la pestaña Mano de Obra en POS y avisa cuando el monto manual es S/ 0.00 antes de continuar', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (url) => {
      if (url === '/api/v1/vehicles') {
        return {
          data: [
            {
              id: 1,
              customerId: 1,
              customerName: 'Luis Paredes',
              customerDocumentType: 'DNI',
              customerDocumentNumber: '44821903',
              customerPhone: '987654321',
              licensePlate: 'ABC-123',
              specialPlate: false,
              vin: null,
              model: 'Yaris',
              manufactureYear: 2021,
              trimVersion: '1.5 CVT',
              currentMileageKm: 39850,
              suggestedPreventiveKit: null,
            },
          ],
        } as never
      }
      if (url === '/api/v1/maintenance-kits') return { data: [] } as never
      if (url === '/api/v1/parts') {
        return {
          data: [
            {
              id: 5,
              sku: 'TOY-OIL-530',
              oemReferenceCode: '08880-83389',
              brand: 'TOYOTA_OEM',
              name: 'Aceite Sintético 5W-30',
              category: 'Aceites',
              compatibleSummary: 'Yaris',
              salePriceIgv: 165,
              currentStock: 10,
              minStock: 2,
              reorderPoint: 4,
              alertLevel: 'NORMAL',
              availableEquivalents: [],
            },
          ],
        } as never
      }
      return { data: [] } as never
    })
    const postSpy = vi.spyOn(api, 'post').mockResolvedValue({
      data: {
        id: 99,
        quoteNumber: 'COT-2026-00099',
        status: 'PENDIENTE',
        rejectionReason: null,
        rejectionNotes: null,
        customerId: 1,
        customerName: 'Luis Paredes',
        customerDocumentType: 'DNI',
        customerDocumentNumber: '44821903',
        customerPhone: '987654321',
        vehicleId: 1,
        licensePlate: 'ABC-123',
        vehicleSummary: 'Toyota Yaris 1.5 CVT (2021)',
        mileageAtQuote: 39850,
        manualLaborAmount: 0,
        grossTotalIgv: 165,
        discountPercent: 0,
        discountAmount: 0,
        taxableSubtotal: 139.83,
        igvAmount: 25.17,
        finalTotalIgv: 165,
        validUntil: '2026-12-09',
        notes: null,
        createdByName: 'Admin',
        whatsappUrl: 'https://wa.me/51987654321',
        createdAt: '2026-12-02T19:00:00Z',
        updatedAt: '2026-12-02T19:00:00Z',
        closedAt: null,
        items: [],
      },
    } as never)

    const wrapper = mount(PosCounterView, { attachTo: document.body })
    await flushPromises()

    try {
      // Inicia sin cliente seleccionado por defecto
      expect(wrapper.find('[data-testid="pos-empty-customer-state"]').exists()).toBe(true)

      // Seleccionar vehículo desde el buscador (incluso sin guion)
      await wrapper.get('#pos-plate-search').setValue('abc123')
      await wrapper.get('button[data-vehicle-option]').trigger('click')
      await flushPromises()

      // No existe pestaña Mano de Obra
      expect(wrapper.findAll('[role="tab"]')).toHaveLength(0)

      // Agregar repuesto
      const addBtn = wrapper.findAll('button').find((b) => b.text().includes('+ Agregar'))
      expect(addBtn).toBeTruthy()
      await addBtn!.trigger('click')

      // Intentar ingresar negativo en mano de obra -> se fuerza a 0
      const laborInput = wrapper.get<HTMLInputElement>('#manual-labor-input')
      await laborInput.setValue('-25')
      expect(useQuoteDraftStore().manualLaborAmount).toBe(0)

      // Guardar pendiente con mano de obra = 0 -> abre aviso sin enviar todavía
      const savePendingBtn = wrapper.findAll('button').find((b) => b.text().includes('Guardar Pendiente'))
      expect(savePendingBtn).toBeTruthy()
      await savePendingBtn!.trigger('click')
      expect(wrapper.find('[data-testid="zero-labor-confirm-modal"]').exists()).toBe(true)
      expect(postSpy).not.toHaveBeenCalled()

      // Volver cierra el modal y enfoca el campo de mano de obra
      await wrapper.get('[data-testid="zero-labor-back-btn"]').trigger('click')
      await flushPromises()
      expect(wrapper.find('[data-testid="zero-labor-confirm-modal"]').exists()).toBe(false)
      expect(document.activeElement).toBe(laborInput.element)

      // Confirmar continuar con S/ 0.00 -> sí envía payload con manualLaborAmount: 0
      await savePendingBtn!.trigger('click')
      await wrapper.get('[data-testid="zero-labor-continue-btn"]').trigger('click')
      await flushPromises()
      expect(postSpy).toHaveBeenCalledWith(
        '/api/v1/quotes',
        expect.objectContaining({ manualLaborAmount: 0 }),
      )
    } finally {
      getSpy.mockRestore()
      postSpy.mockRestore()
      wrapper.unmount()
    }
  })

  it('limpia borrador obsoleto cuando editingQuoteId de LocalStorage ya no existe (404)', async () => {
    const draft = useQuoteDraftStore()
    draft.editingQuoteId = 10
    draft.editingQuoteNumber = 'COT-2026-00043'
    draft.addPart({ id: 5, sku: 'TOY-OIL-530', name: 'Aceite', brand: 'TOYOTA_OEM', salePriceIgv: 165 })

    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (url) => {
      if (url === '/api/v1/quotes/10') {
        const err = { isAxiosError: true, response: { status: 404 } }
        throw err
      }
      if (url === '/api/v1/vehicles') return { data: [] } as never
      if (url === '/api/v1/maintenance-kits') return { data: [] } as never
      if (url === '/api/v1/parts') return { data: [] } as never
      return { data: [] } as never
    })

    const wrapper = mount(PosCounterView, { attachTo: document.body })
    await flushPromises()

    try {
      expect(draft.editingQuoteId).toBeNull()
      expect(draft.editingQuoteNumber).toBeNull()
      expect(draft.items).toHaveLength(0)
    } finally {
      getSpy.mockRestore()
      wrapper.unmount()
    }
  })

  it('monta PosCounterView con una sola carga de repuestos y cierra el selector con Esc o focusout', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (url) => {
      if (url === '/api/v1/vehicles') {
        return {
          data: [
            {
              id: 1,
              customerId: 1,
              customerName: 'Luis Paredes',
              customerDocumentType: 'DNI',
              customerDocumentNumber: '44821903',
              customerPhone: '987654321',
              licensePlate: 'ABC-123',
              specialPlate: false,
              vin: null,
              model: 'Yaris',
              manufactureYear: 2021,
              trimVersion: '1.5 CVT',
              currentMileageKm: 39850,
              suggestedPreventiveKit: null,
            },
          ],
        } as never
      }
      if (url === '/api/v1/labor-rates') return { data: [] } as never
      if (url === '/api/v1/maintenance-kits') return { data: [] } as never
      if (url === '/api/v1/parts') return { data: [] } as never
      return { data: [] } as never
    })

    const wrapper = mount(PosCounterView, { attachTo: document.body })
    await flushPromises()

    try {
      const partsCalls = getSpy.mock.calls.filter(([url]) => url === '/api/v1/parts')
      expect(partsCalls).toHaveLength(1)
      expect(partsCalls[0]?.[1]).toBeUndefined()

      const searchInput = wrapper.get('#pos-plate-search')
      await searchInput.trigger('focus')
      expect(wrapper.find('[data-testid="pos-vehicle-dropdown"]').exists()).toBe(true)

      await searchInput.trigger('keydown', { key: 'Escape' })
      expect(wrapper.find('[data-testid="pos-vehicle-dropdown"]').exists()).toBe(false)

      await searchInput.trigger('focus')
      expect(wrapper.find('[data-testid="pos-vehicle-dropdown"]').exists()).toBe(true)

      const outsideBtn = wrapper.findAll('button').find(b => b.text().includes('Nuevo Cliente/Auto'))
      expect(outsideBtn).toBeTruthy()
      await searchInput.trigger('focusout', { relatedTarget: outsideBtn!.element })
      expect(wrapper.find('[data-testid="pos-vehicle-dropdown"]').exists()).toBe(false)
    } finally {
      getSpy.mockRestore()
      wrapper.unmount()
    }
  })

  it('normaliza nombres y distingue RUC 10 de RUC 20', () => {
    expect(normalizeCustomerName('  jOrGe   chipoco ', false)).toBe('Jorge Chipoco')
    expect(normalizeCustomerName('transportes lima s.a.c.', true)).toBe('Transportes Lima S.A.C.')
    expect(matchesCustomerType('NATURAL', 'RUC', '10123456789')).toBe(true)
    expect(matchesCustomerType('NATURAL', 'RUC', '20123456789')).toBe(false)
    expect(matchesCustomerType('EMPRESA', 'DNI', '12345678')).toBe(false)
  })

  it('calcula desglose exacto de IGV 18% incluido y aplica tope de descuento por rol', () => {
    const draft = useQuoteDraftStore()
    draft.addPart({ id: 1, sku: 'TOY-FIL-041', name: 'Filtro Aceite', brand: 'TOYOTA_OEM', salePriceIgv: 45 })
    draft.addPart({ id: 5, sku: 'TOY-OIL-530', name: 'Aceite 5W-30', brand: 'TOYOTA_OEM', salePriceIgv: 165 })
    draft.addPart({ id: 7, sku: 'TOY-PAD-523', name: 'Pastillas OEM', brand: 'TOYOTA_OEM', salePriceIgv: 190 })
    draft.addLabor({ id: 3, code: 'MO-MANT-40K', serviceName: 'Mantenimiento 40k', priceIgv: 80 })

    expect(draft.grossTotalIgv).toBe(480.0)
    expect(draft.taxableSubtotal).toBe(406.78)
    expect(draft.igvAmount).toBe(73.22)
    expect(draft.finalTotalIgv).toBe(480.0)

    // Recepcionista intenta 12% -> se topa en 5%
    draft.setCappedDiscount(12, 5)
    expect(draft.discountPercent).toBe(5)
    expect(draft.discountAmount).toBe(24.0)
    expect(draft.finalTotalIgv).toBe(456.0)

    // Admin aplica 10% -> permitido hasta 15%
    draft.setCappedDiscount(10, 15)
    expect(draft.discountPercent).toBe(10)
    expect(draft.finalTotalIgv).toBe(432.0)
  })

  it('precarga Kit Preventivo sugerido sin duplicar repuestos existentes y persiste en LocalStorage', () => {
    const draft = useQuoteDraftStore()
    const kit: MaintenanceKit = {
      id: 1,
      code: 'KIT-YARIS-40K',
      name: 'Kit Mantenimiento 40,000 km Yaris',
      model: 'Yaris',
      intervalKm: 40000,
      estimatedKitTotalIgv: 290,
      laborRate: {
        id: 3,
        code: 'MO-MANT-40K',
        serviceName: 'Mantenimiento 40k',
        estimatedHours: 1.5,
        intervalKm: 40000,
        priceIgv: 80,
      },
      parts: [
        {
          partId: 1,
          sku: 'TOY-FIL-041',
          oemReferenceCode: '04152-YZZA6',
          brand: 'TOYOTA_OEM',
          name: 'Filtro Aceite',
          quantity: 1,
          unitPriceIgv: 45,
          currentStock: 18,
          alertLevel: 'NORMAL',
        },
      ],
    }

    draft.loadPreventiveKit(kit)
    draft.loadPreventiveKit(kit)
    draft.persistNow()
    expect(draft.items).toHaveLength(1)
    expect(draft.manualLaborAmount).toBe(80)
    expect(draft.finalTotalIgv).toBe(125)
    expect(localStorage.getItem('crm_toyota_pos_draft_v1')).toContain('TOY-FIL-041')
    expect(localStorage.getItem('crm_toyota_pos_draft_v1')).toContain('"manualLaborAmount":80')
  })

  it('detecta ventana < 2h para renovación silenciosa del JWT de 14h', () => {
    const auth = useAuthStore()
    const inNinetyMin = new Date(Date.now() + 90 * 60 * 1000).toISOString()
    auth.setSession({
      accessToken: 'jwt-demo',
      expiresAt: inNinetyMin,
      userId: 2,
      username: 'recepcion',
      fullName: 'Carlos Mendoza',
      stationLabel: 'Caja 02',
      role: 'RECEPCIONISTA',
      maxDiscountPercent: 5,
    })
    expect(auth.shouldSilentRefresh()).toBe(true)

    const inTenHours = new Date(Date.now() + 10 * 60 * 60 * 1000).toISOString()
    auth.setSession({ ...auth.session!, expiresAt: inTenHours })
    expect(auth.shouldSilentRefresh()).toBe(false)
  })

  it('renderiza Modal A (409 Conflicto de Stock) y emite sustitución en 1 clic', async () => {
    const wrapper = mount(StockConflictModal, {
      props: {
        open: true,
        quoteNumber: 'COT-2026-00042',
        conflicts: [
          {
            partId: 6,
            sku: 'AIS-PAD-0D1',
            oemReferenceCode: '04465-0D150',
            partName: 'Pastillas Delanteras',
            brand: 'AISIN',
            requestedQty: 2,
            availableQty: 0,
            compatibleEquivalents: [
              {
                partId: 8,
                sku: 'DEN-PAD-523',
                oemReferenceCode: '04465-0D150',
                brand: 'DENSO',
                name: 'Pastillas Cerámicas',
                salePriceIgv: 175,
                currentStock: 6,
                alertLevel: 'NORMAL',
              },
            ],
          },
        ],
      },
    })

    expect(wrapper.text()).toContain('COT-2026-00042')
    expect(wrapper.text()).toContain('DEN-PAD-523')
    await wrapper.find('button.bg-light-primary').trigger('click')
    expect(wrapper.emitted('substitute')?.[0]).toEqual([6, 8])

    await wrapper.get('[data-testid="force-approve-no-stock-btn"]').trigger('click')
    expect(wrapper.emitted('forceApprove')).toHaveLength(1)
  })

  it('renderiza Modal B (Rechazo con reintegro de stock si estaba APROBADA)', async () => {
    const wrapper = mount(RejectQuoteModal, {
      props: {
        open: true,
        quoteNumber: 'COT-2026-00040',
        customerName: 'María Quispe',
        currentStatus: 'APROBADA',
      },
    })

    expect(wrapper.text()).toContain('reintegrarán atómicamente')
    await wrapper.find('button.bg-light-primary').trigger('click')
    expect(wrapper.emitted('confirm')?.[0]).toEqual(['FALTA_STOCK', ''])
  })

  it('renderiza PartPriceModal con cálculo en vivo de Base + IGV 18% y preserva stock al editar', async () => {
    const wrapper = mount(PartPriceModal, {
      props: {
        open: true,
        part: {
          id: 7,
          sku: 'TOY-PAD-523',
          oemReferenceCode: '04465-0D150',
          brand: 'TOYOTA_OEM',
          name: 'Pastillas de Freno Delanteras OEM',
          category: 'Frenos',
          compatibleSummary: 'Yaris (14-24)',
          salePriceIgv: 190,
          currentStock: 9,
          minStock: 4,
          reorderPoint: 8,
          alertLevel: 'NORMAL',
          availableEquivalents: [],
        },
      },
    })

    expect(wrapper.get('[data-testid="part-tax-preview"]').text()).toContain('Base imponible: S/ 161.02')
    expect(wrapper.get('[data-testid="part-tax-preview"]').text()).toContain('IGV 18%: S/ 28.98')

    await wrapper.get('#part-sale-price').setValue('236.00')
    expect(wrapper.get('[data-testid="part-tax-preview"]').text()).toContain('Base imponible: S/ 200.00')
    expect(wrapper.get('[data-testid="part-tax-preview"]').text()).toContain('IGV 18%: S/ 36.00')

    await wrapper.get('form').trigger('submit')
    const emitted = wrapper.emitted('save')?.[0]
    expect(emitted).toBeTruthy()
    expect(emitted?.[1]).toBe(7)
    expect(emitted?.[0]).toMatchObject({
      sku: 'TOY-PAD-523',
      salePriceIgv: 236,
      currentStock: 9,
      compatibilities: null,
    })
  })

  it('filtra por modelo Toyota/estado y ordena columnas en QuotesManagementView con cabecera Total', async () => {
    const getSpy = vi.spyOn(api, 'get').mockResolvedValue({
      data: [
        {
          id: 42,
          quoteNumber: 'COT-2026-00042',
          status: 'PENDIENTE',
          rejectionReason: null,
          rejectionNotes: null,
          customerId: 1,
          customerName: 'Luis Paredes',
          customerDocumentType: 'DNI',
          customerDocumentNumber: '44821903',
          customerPhone: '987654321',
          vehicleId: 1,
          licensePlate: 'ABC-123',
          vehicleSummary: 'Toyota Yaris 1.5 CVT (2021)',
          mileageAtQuote: 39850,
          manualLaborAmount: 0,
          grossTotalIgv: 480,
          discountPercent: 0,
          discountAmount: 0,
          taxableSubtotal: 406.78,
          igvAmount: 73.22,
          finalTotalIgv: 480,
          validUntil: '2026-12-09',
          notes: null,
          createdByName: 'Admin',
          whatsappUrl: 'https://wa.me/51987654321',
          createdAt: '2026-12-02T19:00:00Z',
          updatedAt: '2026-12-02T19:00:00Z',
          closedAt: null,
          items: [],
        },
        {
          id: 41,
          quoteNumber: 'COT-2026-00041',
          status: 'APROBADA',
          rejectionReason: null,
          rejectionNotes: null,
          customerId: 2,
          customerName: 'Transportes Del Sur SAC',
          customerDocumentType: 'RUC',
          customerDocumentNumber: '20512345678',
          customerPhone: '987654322',
          vehicleId: 2,
          licensePlate: 'F4T-891',
          vehicleSummary: 'Toyota Hilux 2.8 4x4 (2022)',
          mileageAtQuote: 60000,
          manualLaborAmount: 0,
          grossTotalIgv: 1170,
          discountPercent: 0,
          discountAmount: 0,
          taxableSubtotal: 991.53,
          igvAmount: 178.47,
          finalTotalIgv: 1170,
          validUntil: '2026-12-08',
          notes: null,
          createdByName: 'Admin',
          whatsappUrl: 'https://wa.me/51987654322',
          createdAt: '2026-12-02T18:00:00Z',
          updatedAt: '2026-12-02T18:00:00Z',
          closedAt: null,
          items: [],
        },
      ],
    } as never)

    const wrapper = mount(QuotesManagementView, {
      global: { stubs: { StockConflictModal: true, RejectQuoteModal: true } },
    })
    await flushPromises()

    try {
      expect(wrapper.get('button[data-sort="total"]').text()).toContain('Total')
      expect(wrapper.get('button[data-sort="total"]').text()).not.toContain('IGV')

      // Ordenar por Total desc -> primero Hilux (1170), luego Yaris (480)
      await wrapper.get('button[data-sort="total"]').trigger('click')
      let rows = wrapper.findAll('tbody tr')
      expect(rows).toHaveLength(2)
      expect(rows[0]!.text()).toContain('COT-2026-00041')

      // Segundo clic en Total -> asc -> primero Yaris (480)
      await wrapper.get('button[data-sort="total"]').trigger('click')
      rows = wrapper.findAll('tbody tr')
      expect(rows[0]!.text()).toContain('COT-2026-00042')

      // Filtrar por Vehículo = Hilux
      await wrapper.get('#quotes-vehicle-filter').setValue('Hilux')
      expect(wrapper.findAll('tbody tr')).toHaveLength(1)
      expect(wrapper.findAll('tbody tr')[0]!.text()).toContain('F4T-891')

      // Filtrar por pestaña superior Pendientes (no coincide con Hilux aprobada -> 0 filas)
      const pendingTab = wrapper.findAll('[role="tablist"] button').find((b) => b.text().includes('Pendientes'))
      expect(pendingTab).toBeTruthy()
      await pendingTab!.trigger('click')
      expect(wrapper.findAll('tbody tr')).toHaveLength(0)
    } finally {
      getSpy.mockRestore()
      wrapper.unmount()
    }
  })

  it('separa Apellidos/Nombres para DNI vs Razón Social para RUC y acepta placa de 6 caracteres sin guion', async () => {
    const wrapper = mount(CustomerVehicleQuickModal, {
      props: { open: true },
    })

    // DNI por defecto: muestra Apellidos y Nombres separados
    expect(wrapper.find('#quick-customer-lastnames').exists()).toBe(true)
    expect(wrapper.find('#quick-customer-firstnames').exists()).toBe(true)
    expect(wrapper.find('#quick-customer-fullname').exists()).toBe(false)

    // Placa acepta 6 caracteres seguidos sin guion
    const plateInput = wrapper.get<HTMLInputElement>('#quick-vehicle-plate')
    await plateInput.setValue('abc-123')
    expect(plateInput.element.value).toBe('ABC123')

    // Al cambiar a RUC: muestra un solo campo Razón Social
    await wrapper.get('select').setValue('RUC')
    expect(wrapper.find('#quick-customer-fullname').exists()).toBe(true)
    expect(wrapper.text()).toContain('Razón Social *')
    wrapper.unmount()
  })

  it('agrupa 1 fila por cliente, muestra cotización pendiente y despliega sub-tabla inline para 2+ vehículos', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (url) => {
      if (url === '/api/v1/vehicles') {
        return {
          data: [
            {
              id: 2,
              customerId: 2,
              customerName: 'Transportes Del Sur SAC',
              customerDocumentType: 'RUC',
              customerDocumentNumber: '20512345678',
              customerPhone: '998112233',
              licensePlate: 'F4T-891',
              specialPlate: false,
              vin: null,
              model: 'Hilux',
              manufactureYear: 2023,
              trimVersion: '2.8 4x4 Diesel',
              currentMileageKm: 58900,
              suggestedPreventiveKit: {
                id: 4,
                code: 'KIT-HILUX-60K',
                name: 'Kit Mantenimiento 60,000 km Hilux Diésel',
                model: 'Hilux',
                intervalKm: 60000,
                laborRate: { id: 4, code: 'MO-MANT-60K', serviceName: 'Mant 60k', estimatedHours: 2, intervalKm: 60000, priceIgv: 110 },
                parts: [],
                estimatedKitTotalIgv: 475,
              },
            },
            {
              id: 10,
              customerId: 2,
              customerName: 'Transportes Del Sur SAC',
              customerDocumentType: 'RUC',
              customerDocumentNumber: '20512345678',
              customerPhone: '998112233',
              licensePlate: 'G7M-214',
              specialPlate: false,
              vin: null,
              model: 'Corolla',
              manufactureYear: 2023,
              trimVersion: '1.8 HEV',
              currentMileageKm: 24500,
              suggestedPreventiveKit: null,
            },
            {
              id: 11,
              customerId: 99,
              customerName: 'Cliente Anónimo / Mostrador',
              customerDocumentType: 'DNI',
              customerDocumentNumber: '00000000',
              customerPhone: '000000000',
              licensePlate: 'ANON-000',
              specialPlate: true,
              vin: null,
              model: 'Varios',
              manufactureYear: 2026,
              trimVersion: 'Mostrador',
              currentMileageKm: 0,
              suggestedPreventiveKit: null,
            },
          ],
        } as never
      }
      if (url === '/api/v1/quotes') {
        return {
          data: [
            {
              id: 41,
              quoteNumber: 'COT-2026-00041',
              status: 'PENDIENTE',
              rejectionReason: null,
              rejectionNotes: null,
              customerId: 2,
              customerName: 'Transportes Del Sur SAC',
              customerDocumentType: 'RUC',
              customerDocumentNumber: '20512345678',
              customerPhone: '998112233',
              vehicleId: 2,
              licensePlate: 'F4T-891',
              vehicleSummary: 'Toyota Hilux 2.8 4x4 Diesel (2023)',
              mileageAtQuote: 58900,
              manualLaborAmount: 0,
              grossTotalIgv: 1170,
              discountPercent: 0,
              discountAmount: 0,
              taxableSubtotal: 991.53,
              igvAmount: 178.47,
              finalTotalIgv: 1170,
              validUntil: '2026-12-09',
              notes: null,
              createdByName: 'Admin',
              whatsappUrl: 'https://wa.me/51998112233',
              createdAt: '2026-12-02T18:00:00Z',
              updatedAt: '2026-12-02T18:00:00Z',
              closedAt: null,
              items: [],
            },
          ],
        } as never
      }
      return { data: [] } as never
    })

    const wrapper = mount(CustomersVehiclesView, {
      global: { stubs: { CustomerVehicleQuickModal: true } },
    })
    await flushPromises()

    try {
      // 1 fila única para Transportes Del Sur SAC (oculta ANON-000 y no duplica al cliente)
      expect(wrapper.findAll('tr[data-testid="customer-row"]')).toHaveLength(1)
      expect(wrapper.get('[data-testid="customer-pending-quote-badge"]').text()).toContain('COT-2026-00041')

      // Expandir sub-tabla inline dentro de la tabla
      const expandBtn = wrapper.get('[data-testid="fleet-expand-btn"]')
      expect(expandBtn.text()).toContain('2 vehículos Toyota')
      await expandBtn.trigger('click')

      const expandedRow = wrapper.get('tr[data-testid="fleet-expanded-row"]')
      expect(expandedRow.text()).toContain('F4T-891')
      expect(expandedRow.text()).toContain('G7M-214')
      expect(expandedRow.text()).toContain('Kit Mantenimiento 60,000 km Hilux Diésel')
    } finally {
      getSpy.mockRestore()
      wrapper.unmount()
    }
  })

  it('renderiza StaffManagementView con equipo, gráfico diario de recepcionistas y bitácora de almaceneros', async () => {
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (url) => {
      if (url === '/api/v1/staff') {
        return {
          data: [
            {
              id: 2,
              username: 'recepcion',
              fullName: 'Carlos Mendoza',
              stationLabel: 'Caja 02',
              role: 'RECEPCIONISTA',
              active: true,
              createdAt: '2026-12-01T10:00:00Z',
              salesCount: 3,
              totalSalesSoles: 1120,
              stockEntriesCount: 0,
            },
            {
              id: 3,
              username: 'almacen',
              fullName: 'Miguel Huamán',
              stationLabel: 'Almacén Central',
              role: 'ALMACEN',
              active: true,
              createdAt: '2026-12-01T10:00:00Z',
              salesCount: 0,
              totalSalesSoles: 0,
              stockEntriesCount: 2,
            },
          ],
        } as never
      }
      if (url === '/api/v1/staff/receptionists/2/daily-sales') {
        return {
          data: {
            userId: 2,
            username: 'recepcion',
            fullName: 'Carlos Mendoza',
            days: 14,
            totalSalesCount: 3,
            totalAmountSoles: 1120,
            dailySeries: [
              { date: '2026-12-01', label: '01/12', salesCount: 1, totalAmountSoles: 350 },
              { date: '2026-12-02', label: '02/12', salesCount: 2, totalAmountSoles: 770 },
            ],
          },
        } as never
      }
      if (url === '/api/v1/staff/warehouse-activity') {
        return {
          data: [
            {
              movementId: 101,
              performedBy: 'almacen',
              workerFullName: 'Miguel Huamán',
              sku: 'TOY-FIL-041',
              partName: 'Filtro de Aceite Cartucho',
              movementType: 'INGRESO_COMPRA',
              quantityDelta: 10,
              stockAfter: 28,
              supplierName: 'Mitsui Automotriz',
              referenceDoc: 'FAC-001',
              unitCost: 30,
              createdAt: '2026-12-02T15:00:00Z',
            },
          ],
        } as never
      }
      return { data: [] } as never
    })

    const wrapper = mount(StaffManagementView)
    await flushPromises()

    try {
      expect(wrapper.findAll('tr[data-testid="staff-row"]')).toHaveLength(2)
      expect(wrapper.text()).toContain('Carlos Mendoza')
      expect(wrapper.text()).toContain('Miguel Huamán')

      // Pestaña de gráfico de ventas diarias
      await wrapper.get('[data-testid="tab-staff-sales"]').trigger('click')
      await flushPromises()
      expect(wrapper.get('[data-testid="receptionist-sales-chart"]').text()).toContain('Carlos Mendoza')
      expect(wrapper.get('[data-testid="receptionist-sales-chart"]').text()).toContain('02/12')

      // Pestaña de bitácora de almaceneros
      await wrapper.get('[data-testid="tab-staff-warehouse"]').trigger('click')
      await flushPromises()
      expect(wrapper.get('[data-testid="warehouse-activity-table"]').text()).toContain('Miguel Huamán')
      expect(wrapper.get('[data-testid="warehouse-activity-table"]').text()).toContain('Filtro de Aceite Cartucho')
    } finally {
      getSpy.mockRestore()
      wrapper.unmount()
    }
  })

  it('renderiza SuperAdminConsoleView con KPIs, filtros, creación y suspensión de talleres', async () => {
    const getSpy = vi.spyOn(api, 'get').mockResolvedValue({
      data: {
        activeCount: 2,
        proCount: 1,
        basicCount: 1,
        suspendedCount: 0,
        tenants: [
          {
            id: 1,
            code: 'surquillo-motors',
            businessName: 'Surquillo Motors SAC',
            ruc: '20601234561',
            address: 'Av. Angamos Este 1840',
            phone: '+51 999 888 777',
            email: 'admin@surquillo.pe',
            subscriptionPlan: 'PRO',
            status: 'ACTIVO',
            adminFullName: 'Farid Briceño',
            adminUsername: 'admin',
            userCount: 3,
            quoteCount: 12,
            createdAt: '2026-12-01T10:00:00Z',
          },
          {
            id: 2,
            code: 'san-borja-express',
            businessName: 'San Borja Express SAC',
            ruc: '20608877665',
            address: 'Av. Aviación 2400',
            phone: '+51 987 111 222',
            email: null,
            subscriptionPlan: 'BASICO',
            status: 'ACTIVO',
            adminFullName: 'Miguel Torres',
            adminUsername: 'mtorres',
            userCount: 2,
            quoteCount: 5,
            createdAt: '2026-12-02T10:00:00Z',
          },
        ],
      },
    } as never)

    const patchSpy = vi.spyOn(api, 'patch').mockResolvedValue({ data: {} } as never)
    const wrapper = mount(SuperAdminConsoleView)
    await flushPromises()

    try {
      expect(wrapper.get('[data-testid="kpi-active-tenants"]').text()).toBe('2')
      expect(wrapper.get('[data-testid="kpi-pro-tenants"]').text()).toBe('1')
      expect(wrapper.get('[data-testid="kpi-basic-tenants"]').text()).toBe('1')
      expect(wrapper.findAll('tr[data-testid="tenant-row"]')).toHaveLength(2)

      // Filtrar por plan BASICO
      await wrapper.get('#plan-filter').setValue('BASICO')
      expect(wrapper.findAll('tr[data-testid="tenant-row"]')).toHaveLength(1)
      expect(wrapper.text()).toContain('San Borja Express SAC')

      // Abrir modal "+ Nuevo Taller"
      await wrapper.get('[data-testid="button-new-tenant"]').trigger('click')
      expect(wrapper.find('[data-testid="tenant-provision-modal"]').exists()).toBe(true)

      // Suspender taller filtrado
      await wrapper.get('[data-testid="toggle-tenant-status-btn"]').trigger('click')
      expect(patchSpy).toHaveBeenCalledWith('/api/v1/platform/tenants/2/status', { status: 'SUSPENDIDO' })
    } finally {
      getSpy.mockRestore()
      patchSpy.mockRestore()
      wrapper.unmount()
    }
  })

  it('muestra imagen por repuesto en el cotizador POS, abre vista previa ampliada y la incluye en la proforma', async () => {
    expect(resolvePartImage({ name: 'Filtro de Aceite Cartucho', category: 'Filtros' }).src).toBe('/images/parts/filtro-aceite.svg')
    expect(resolvePartImage({ name: 'Pastillas de Freno Delanteras OEM', category: 'Frenos' }).src).toBe('/images/parts/pastillas-freno.svg')
    expect(resolvePartImage({ name: 'Bujías Iridium (Set x4)', category: 'Encendido' }).src).toBe('/images/parts/bujias-iridium.svg')
    expect(resolvePartImage({ name: 'Kit de Embrague Reforzado 275mm', category: 'Embrague' }).src).toBe('/images/parts/kit-embrague.svg')
    expect(resolvePartImage({ name: 'Custom', imageUrl: 'https://cdn.example.com/part.png' }).src).toBe('https://cdn.example.com/part.png')
    expect(resolvePartImage({ name: 'Accesorio Desconocido', category: 'Otros' }).src).toBe('/images/parts/repuesto-generico.svg')

    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (url) => {
      if (url === '/api/v1/vehicles') return { data: [] } as never
      if (url === '/api/v1/maintenance-kits') return { data: [] } as never
      if (url === '/api/v1/parts') {
        return {
          data: [
            {
              id: 7,
              sku: 'TOY-PAD-523',
              oemReferenceCode: '04465-0D150',
              brand: 'TOYOTA_OEM',
              name: 'Pastillas de Freno Delanteras OEM',
              category: 'Frenos',
              compatibleSummary: 'Yaris (14-24)',
              salePriceIgv: 190,
              currentStock: 9,
              minStock: 4,
              reorderPoint: 8,
              alertLevel: 'NORMAL',
              availableEquivalents: [],
            },
          ],
        } as never
      }
      return { data: [] } as never
    })

    const wrapper = mount(PosCounterView, { attachTo: document.body })
    await flushPromises()

    try {
      const thumbBtn = wrapper.get('[data-testid="part-image-thumb"]')
      expect(thumbBtn.get('img').attributes('src')).toBe('/images/parts/pastillas-freno.svg')

      // Abrir vista previa ampliada al hacer clic en la miniatura
      await thumbBtn.trigger('click')
      const modal = wrapper.get('[data-testid="part-image-preview-modal"]')
      expect(modal.text()).toContain('Pastillas de Freno Delanteras OEM')
      expect(modal.get('img').attributes('src')).toBe('/images/parts/pastillas-freno.svg')

      // Agregar a la proforma desde el modal -> cierra modal y muestra miniatura en el ticket
      await wrapper.get('[data-testid="part-preview-add-btn"]').trigger('click')
      expect(wrapper.find('[data-testid="part-image-preview-modal"]').exists()).toBe(false)
      expect(wrapper.get('[data-testid="quote-item-image"]').attributes('src')).toBe('/images/parts/pastillas-freno.svg')
    } finally {
      getSpy.mockRestore()
      wrapper.unmount()
    }
  })
})
