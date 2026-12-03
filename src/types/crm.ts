export type Role = 'SUPER_ADMIN' | 'ADMIN' | 'RECEPCIONISTA' | 'ALMACEN'
export type SubscriptionPlan = 'BASICO' | 'PRO'
export type TenantStatus = 'ACTIVO' | 'SUSPENDIDO'
export type CustomerType = 'ALL' | 'NATURAL' | 'EMPRESA'
export type DocumentType = 'DNI' | 'RUC'
export type PartBrand = 'TOYOTA_OEM' | 'DENSO' | 'AISIN' | 'ALTERNATIVO'
export type StockAlertLevel = 'CRITICO' | 'ALERTA' | 'NORMAL'
export type QuoteStatus = 'PENDIENTE' | 'APROBADA' | 'CERRADA' | 'RECHAZADA'
export type RejectionReason = 'FALTA_STOCK' | 'PRECIO' | 'TIEMPO_ESPERA' | 'OTRO'
export type QuoteItemType = 'PART' | 'LABOR'

export interface AuthSession {
  accessToken: string
  expiresAt: string
  userId: number
  username: string
  fullName: string
  stationLabel: string
  role: Role
  maxDiscountPercent: number
  tenantId?: number | null
  tenantName?: string | null
  subscriptionPlan?: SubscriptionPlan | null
}

export interface WorkshopSettings {
  businessName: string
  slogan: string
  ruc: string
  address: string
  phone: string
  email: string | null
  currencySymbol: string
  quoteValidityDays: number
  updatedAt: string
}

export interface EquivalentPartOption {
  partId: number
  sku: string
  oemReferenceCode: string
  brand: PartBrand
  name: string
  salePriceIgv: number
  currentStock: number
  alertLevel: StockAlertLevel
}

export interface PartItem {
  id: number
  sku: string
  oemReferenceCode: string
  brand: PartBrand
  name: string
  category: string
  compatibleSummary: string
  salePriceIgv: number
  currentStock: number
  minStock: number
  reorderPoint: number | null
  alertLevel: StockAlertLevel
  imageUrl?: string | null
  availableEquivalents: EquivalentPartOption[]
  automaticLabor?: LaborRateItem | null
}

export interface LaborRateItem {
  id: number
  code: string
  serviceName: string
  estimatedHours: number
  intervalKm: number | null
  priceIgv: number
}

export interface KitPartLine {
  automaticLabor?: LaborRateItem | null
  partId: number
  sku: string
  oemReferenceCode: string
  brand: PartBrand
  name: string
  quantity: number
  unitPriceIgv: number
  currentStock: number
  alertLevel: StockAlertLevel
}

export interface MaintenanceKit {
  id: number
  code: string
  name: string
  model: string
  intervalKm: number
  laborRate: LaborRateItem
  parts: KitPartLine[]
  estimatedKitTotalIgv: number
}

export interface CustomerItem {
  id: number
  documentType: DocumentType
  documentNumber: string
  fullName: string
  phone: string
  email: string | null
  address: string | null
  dataConsentAccepted: boolean
  dataConsentAt: string
  consentVersion: string
}

export interface VehicleItem {
  id: number
  customerId: number
  customerName: string
  customerDocumentType: DocumentType
  customerDocumentNumber: string
  customerPhone: string
  licensePlate: string
  specialPlate: boolean
  vin: string | null
  model: string
  manufactureYear: number
  trimVersion: string
  currentMileageKm: number
  suggestedPreventiveKit: MaintenanceKit | null
}

export interface DraftCartLine {
  automaticLabor?: boolean
  suggestedLabor?: LaborRateItem | null
  oemReferenceCode?: string | null
  itemType: QuoteItemType
  partId: number | null
  laborRateId: number | null
  code: string
  description: string
  unitPriceIgv: number
  quantity: number
}

export interface QuoteItemResponse {
  automaticLabor?: boolean
  suggestedLabor?: LaborRateItem | null
  oemReferenceCode?: string | null
  id: number
  itemType: QuoteItemType
  partId: number | null
  laborRateId: number | null
  itemCode: string
  description: string
  quantity: number
  unitPriceIgv: number
  lineTotalIgv: number
  availableStock: number | null
}

export interface QuoteResponse {
  id: number
  quoteNumber: string
  status: QuoteStatus
  rejectionReason: RejectionReason | null
  rejectionNotes: string | null
  customerId: number
  customerName: string
  customerDocumentType: string
  customerDocumentNumber: string
  customerPhone: string
  vehicleId: number
  licensePlate: string
  vehicleSummary: string
  mileageAtQuote: number
  manualLaborAmount?: number
  grossTotalIgv: number
  discountPercent: number
  discountAmount: number
  taxableSubtotal: number
  igvAmount: number
  finalTotalIgv: number
  validUntil: string
  notes: string | null
  createdByName: string
  whatsappUrl: string
  createdAt: string
  updatedAt: string
  closedAt: string | null
  items: QuoteItemResponse[]
}

export interface StockConflictDetail {
  partId: number
  sku: string
  oemReferenceCode: string
  partName: string
  brand: PartBrand
  requestedQty: number
  availableQty: number
  compatibleEquivalents: EquivalentPartOption[]
}

export interface RestockAlertRow {
  partId: number
  sku: string
  oemReferenceCode: string
  partName: string
  brand: PartBrand
  compatibleModels: string
  currentStock: number
  minStock: number
  predictedDemand: number
  reorderPoint: number
  suggestedOrderQty: number
  alertLevel: StockAlertLevel
}

export interface ForecastDashboardResponse {
  modelHealth: {
    modelVersion: string
    horizonLabel: string
    r2: number
    wapePercent: number
    rmse: number
    mapeNonzeroPercent: number
    adi: number
    executionSource: string
    calculatedAt: string
  }
  criticalCount: number
  warningCount: number
  lostSales: {
    lostAmountLackOfStockSoles: number
    rejectedQuotesLackOfStockCount: number
    totalRejectedQuotesCount: number
  }
  conversion: {
    conversionRatePercent: number
    approvedOrClosedCount: number
    totalDecidedOrActiveCount: number
  }
  alerts: RestockAlertRow[]
}

export interface InventoryMovementItem {
  id: number
  partId: number
  sku: string
  partName: string
  movementType: string
  quantityDelta: number
  stockAfter: number
  supplierName: string | null
  referenceDoc: string | null
  unitCost: number | null
  performedBy: string
  createdAt: string
}

export interface StaffMemberItem {
  id: number
  username: string
  fullName: string
  stationLabel: string
  role: Role
  active: boolean
  createdAt: string
  salesCount: number
  totalSalesSoles: number
  stockEntriesCount: number
}

export interface DailySalesPoint {
  date: string
  label: string
  salesCount: number
  totalAmountSoles: number
}

export interface ReceptionistSalesResponse {
  userId: number
  username: string
  fullName: string
  days: number
  totalSalesCount: number
  totalAmountSoles: number
  dailySeries: DailySalesPoint[]
}

export interface WarehouseActivityItem {
  movementId: number
  performedBy: string
  workerFullName: string
  sku: string
  partName: string
  movementType: string
  quantityDelta: number
  stockAfter: number
  supplierName: string | null
  referenceDoc: string | null
  unitCost: number | null
  createdAt: string
}

export interface TenantSummaryItem {
  id: number
  code: string
  businessName: string
  ruc: string
  address: string
  phone: string
  email: string | null
  subscriptionPlan: SubscriptionPlan
  status: TenantStatus
  adminFullName: string
  adminUsername: string
  userCount: number
  quoteCount: number
  createdAt: string
}

export interface PlatformTenantsDashboardResponse {
  activeCount: number
  proCount: number
  basicCount: number
  suspendedCount: number
  tenants: TenantSummaryItem[]
}
