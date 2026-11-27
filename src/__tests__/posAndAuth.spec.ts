import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { useQuoteDraftStore } from '@/stores/quoteDraft'
import { useAuthStore } from '@/stores/auth'
import StockConflictModal from '@/components/StockConflictModal.vue'
import RejectQuoteModal from '@/components/RejectQuoteModal.vue'
import PartPriceModal from '@/components/PartPriceModal.vue'
import { matchesCustomerType, normalizeCustomerName } from '@/utils/customers'
import type { MaintenanceKit } from '@/types/crm'

describe('CRM-TOYOTA Frontend Mostrador & Modales Stitch', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('agrega mano de obra una sola vez y la retira con el último repuesto', () => {
    const draft = useQuoteDraftStore()
    const labor = { id: 15, code: 'MO-AUTO-ACEITE', serviceName: 'Cambio de aceite', priceIgv: 35, estimatedHours: 0.5, intervalKm: null }
    const oil = { id: 5, sku: 'TOY-OIL-530', name: 'Aceite', brand: 'TOYOTA_OEM', salePriceIgv: 165, automaticLabor: labor }
    const filter = { id: 1, sku: 'TOY-FIL-041', name: 'Filtro', brand: 'TOYOTA_OEM', salePriceIgv: 45, automaticLabor: labor }
    draft.addPart(oil)
    expect(draft.finalTotalIgv).toBe(200)
    draft.addPart(oil)
    draft.addPart(filter)
    expect(draft.finalTotalIgv).toBe(410)
    expect(draft.items.filter(i => i.automaticLabor)).toHaveLength(1)
    draft.removeItem(draft.items.findIndex(i => i.partId === oil.id))
    expect(draft.finalTotalIgv).toBe(80)
    draft.removeItem(draft.items.findIndex(i => i.partId === filter.id))
    expect(draft.finalTotalIgv).toBe(0)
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

    kit.parts[0]!.automaticLabor = { id: 15, code: 'MO-AUTO-ACEITE', serviceName: 'Cambio de aceite', priceIgv: 35, estimatedHours: 0.5, intervalKm: null }
    draft.loadPreventiveKit(kit)
    draft.loadPreventiveKit(kit)
    draft.persistNow()
    expect(draft.items).toHaveLength(2)
    expect(draft.finalTotalIgv).toBe(125)
    expect(localStorage.getItem('crm_toyota_pos_draft_v1')).toContain('TOY-FIL-041')
    expect(localStorage.getItem('crm_toyota_pos_draft_v1')).toContain('MO-MANT-40K')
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
})
