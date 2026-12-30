import { api } from './client'
import type {
  ApiResponse,
  ArchetypeRole,
  AuditLog,
  CityMaster,
  CountryMaster,
  CourierMaster,
  CreateServiceTicketPayload,
  Customer,
  DashboardMetrics,
  EffectiveScope,
  EmailSetting,
  EngineerSparesCustody,
  FreightLedgerEntry,
  FreightRateCard,
  InventoryBinStock,
  InventoryOverview,
  InventoryStockRequest,
  StockBinType,
  TransitLossClaim,
  CarrierScorecard,
  WarehouseDispatch,
  WarehouseExpense,
  WarehouseFatInspection,
  WarehouseHub,
  InventoryStockMovement,
  InventoryAuditLedgerResponse,
  InventoryReconciliationRow,
  ProductAuditTimeline,
  ProductCategory,
  ProductPriceHistoryEntry,
  Ss8CockpitResponse,
  Ss8DispatchLog,
  Ss8MetricItem,
  Ss8ReportRunResult,
  Ss8ReportSavedView,
  Ss8WhatsAppBriefing,
  ApiAccessLogEntry,
  AuditChainVerificationResult,
  DownloadAuditLogEntry,
  TelemetryOverviewStats,
  UiTelemetryEventEntry,
  ApprovalChain,
  ApprovalRequestItem,
  CustomerSite,
  HrLeaveEntry,
  SiteAsset,
  SiteEngineerMapping,
  TempSiteRecord,
  EmailTemplate,
  Invoice,
  Order,
  SupplyType,
  CustomerStateGstin,
  CreditScreeningResult,
  SoTallySyncQueueItem,
  SoAssetAllocation,
  EpcMilestone,
  OrderWithMilestones,
  PaginatedMasterResponse,
  PaginatedResult,
  PermissionMatrixItem,
  PincodeLookupResult,
  PincodeMaster,
  PostalDivisionMaster,
  PostOfficeMaster,
  Product,
  RfpBid,
  RoleType,
  SalesLead,
  SalesQuotation,
  SalesVisit,
  ScrapRecord,
  ServiceCategory,
  ServiceTicket,
  ServiceTicketAttachmentItem,
  ServiceTicketHistoryItem,
  ServiceTicketListResponse,
  SiRfpCluster,
  SiteSettings,
  StateMaster,
  TenderGuarantee,
  TenderRecord,
  User,
  UserDataScopeConfig,
  UserScopeMode,
  UserScopeSummary,
  ZoneMaster,
} from '@/types'

export const authApi = {
  login: async (credentials: { email: string; password: string }) => {
    const res = (await api.post('/auth/login', credentials)) as unknown as ApiResponse<{
      token: string
      user: User
    }>
    return res.data!
  },
  me: async () => {
    const res = (await api.get('/auth/me')) as unknown as ApiResponse<User>
    return res.data!
  },
}

export const identityApi = {
  getRoles: async () => {
    const res = (await api.get('/identity/roles')) as unknown as ApiResponse<{
      role_types: {
        key: RoleType
        name: string
        screens: string[]
        description: string
      }[]
      archetypes: ArchetypeRole[]
      formula: string
    }>
    return res.data!
  },
  getUsers: async () => {
    const res = (await api.get('/users')) as unknown as ApiResponse<User[]>
    return res.data!
  },
  createUser: async (data: Partial<User> & { password?: string }) => {
    const res = (await api.post('/users', data)) as unknown as ApiResponse<User>
    return res.data!
  },
  updateUser: async (id: number, data: Partial<User> & { password?: string }) => {
    const res = (await api.put(`/users/${id}`, data)) as unknown as ApiResponse<User>
    return res.data!
  },
  deleteUser: async (id: number) => {
    const res = (await api.delete(`/users/${id}`)) as unknown as ApiResponse<null>
    return res
  },
  getMatrix: async () => {
    const res = (await api.get('/identity/matrix')) as unknown as ApiResponse<PermissionMatrixItem[]>
    return res.data!
  },
  updateMatrix: async (id: number, data: Partial<PermissionMatrixItem>) => {
    const res = (await api.put(`/identity/matrix/${id}`, data)) as unknown as ApiResponse<boolean>
    return res.data!
  },
  bulkUpdateRole: async (role: string, preset: 'all' | 'read_only' | 'standard' | 'none') => {
    const res = (await api.put(`/identity/matrix/role/${encodeURIComponent(role)}`, { preset })) as unknown as ApiResponse<boolean>
    return res.data!
  },
  getMyScope: async (moduleKey = 'ALL') => {
    const res = (await api.get('/identity/my-scope', { params: { module_key: moduleKey } })) as unknown as ApiResponse<EffectiveScope>
    return res.data!
  },
  getScopeSummaries: async () => {
    const res = (await api.get('/identity/scopes')) as unknown as ApiResponse<Record<number, UserScopeSummary>>
    return res.data!
  },
  getUserScope: async (userId: number, moduleKey = 'ALL') => {
    const res = (await api.get(`/identity/users/${userId}/scope`, { params: { module_key: moduleKey } })) as unknown as ApiResponse<UserDataScopeConfig>
    return res.data!
  },
  updateUserScope: async (
    userId: number,
    data: {
      module_key?: string
      scope_mode: UserScopeMode
      zone_ids: number[]
      state_ids: number[]
      city_ids: number[]
    }
  ) => {
    const res = (await api.put(`/identity/users/${userId}/scope`, data)) as unknown as ApiResponse<UserDataScopeConfig>
    return res.data!
  },
}

export const biddingApi = {
  getBids: async () => {
    const res = (await api.get('/rfp-bids')) as unknown as ApiResponse<{
      bids: RfpBid[]
      view_mode: 'executive_unified' | 'salesperson_isolated'
      chinese_wall_active: boolean
      total_bids?: number
      unique_rfp_count?: number
      deduplication_rate?: number
      salesperson_id?: number
      notice?: string
    }>
    return res.data!
  },
  submitBid: async (data: {
    rfp_number: string
    rfp_title?: string
    end_client?: string
    integrator_name: string
    quote_amount: number
    cost_amount?: number
  }) => {
    const res = (await api.post('/rfp-bids', data)) as unknown as ApiResponse<RfpBid>
    return res.data!
  },
}

export const scrapApi = {
  getLedger: async () => {
    const res = (await api.get('/scrap')) as unknown as ApiResponse<{
      records: ScrapRecord[]
      summary: {
        total_entries: number
        total_weight_kg: number
        total_recovery_value: number
        material_breakdown: { material: string; weight: number; value: number }[]
      }
      gate_status: string
    }>
    return res.data!
  },
  submitDischarge: async (data: {
    material_type: string
    weight_kg: number
    serial_number?: string
    defect_reason: string
    warehouse_branch?: string
  }) => {
    const res = (await api.post('/scrap', data)) as unknown as ApiResponse<{
      id: number
      status: string
      message: string
      timestamp: string
    }>
    return res.data!
  },
}

export const dashboardApi = {
  getMetrics: async (forceRefresh = false) => {
    const res = (await api.get('/dashboard', {
      params: forceRefresh ? { refresh: '1' } : undefined,
    })) as unknown as ApiResponse<DashboardMetrics>
    return res.data!
  },
}

export const productApi = {
  getAll: async (params?: {
    page?: number
    limit?: number
    search?: string
    category?: string
    stock_status?: string
    unit?: string
    sort?: string
    all?: boolean
  }) => {
    const res = (await api.get('/products', { params })) as unknown as ApiResponse<
      PaginatedResult<Product> | Product[]
    >
    return res.data!
  },
  getById: async (id: number) => {
    const res = (await api.get(`/products/${id}`)) as unknown as ApiResponse<Product>
    return res.data!
  },
  create: async (data: Partial<Product>) => {
    const res = (await api.post('/products', data)) as unknown as ApiResponse<Product>
    return res.data!
  },
  update: async (id: number, data: Partial<Product> & { price_change_reason?: string }) => {
    const res = (await api.put(`/products/${id}`, data)) as unknown as ApiResponse<Product>
    return res.data!
  },
  adjustStock: async (
    id: number,
    delta: number,
    reason: string,
    meta?: {
      warehouse_id?: number | null
      movement_type?: string
      reference_id?: string
      source_location?: string
      destination_location?: string
      new_cost_price?: number
      new_selling_price?: number
      price_mode?: 'latest_batch' | 'weighted_avg' | 'lot_only'
    }
  ) => {
    const res = (await api.patch(`/products/${id}/stock`, {
      delta,
      reason,
      ...meta,
    })) as unknown as ApiResponse<Product>
    return res.data!
  },
  getAuditTimeline: async (id: number) => {
    const res = (await api.get(`/products/${id}/audit`)) as unknown as ApiResponse<ProductAuditTimeline>
    return res.data!
  },
  getPriceHistory: async (id: number) => {
    const res = (await api.get(`/products/${id}/price-history`)) as unknown as ApiResponse<ProductPriceHistoryEntry[]>
    return res.data!
  },
  delete: async (id: number) => {
    const res = (await api.delete(`/products/${id}`)) as unknown as ApiResponse<null>
    return res.data
  },
}

export const customerApi = {
  getAll: async (params?: { page?: number; limit?: number; search?: string; all?: boolean }) => {
    const res = (await api.get('/customers', { params })) as unknown as ApiResponse<
      PaginatedResult<Customer> | Customer[]
    >
    return res.data!
  },
  getById: async (id: number) => {
    const res = (await api.get(`/customers/${id}`)) as unknown as ApiResponse<Customer>
    return res.data!
  },
  create: async (data: Partial<Customer>) => {
    const res = (await api.post('/customers', data)) as unknown as ApiResponse<Customer>
    return res.data!
  },
  update: async (id: number, data: Partial<Customer>) => {
    const res = (await api.put(`/customers/${id}`, data)) as unknown as ApiResponse<Customer>
    return res.data!
  },
  delete: async (id: number) => {
    const res = (await api.delete(`/customers/${id}`)) as unknown as ApiResponse<null>
    return res.data
  },
}

export const orderApi = {
  getAll: async (params?: { page?: number; limit?: number; status?: string; search?: string }) => {
    const res = (await api.get('/orders', { params })) as unknown as ApiResponse<
      PaginatedResult<Order>
    >
    return res.data!
  },
  getById: async (id: number) => {
    const res = (await api.get(`/orders/${id}`)) as unknown as ApiResponse<Order>
    return res.data!
  },
  create: async (data: {
    customer_id: number
    items: { product_id: number; quantity: number; unit_price?: number }[]
    discount_amount?: number
    notes?: string
  }) => {
    const res = (await api.post('/orders', data)) as unknown as ApiResponse<Order>
    return res.data!
  },
  approve: async (id: number) => {
    const res = (await api.post(`/orders/${id}/approve`)) as unknown as ApiResponse<Order>
    return res.data!
  },
  reject: async (id: number, reason: string) => {
    const res = (await api.post(`/orders/${id}/reject`, { reason })) as unknown as ApiResponse<Order>
    return res.data!
  },
}

export const invoiceApi = {
  getAll: async (params?: { page?: number; limit?: number; status?: string; search?: string }) => {
    const res = (await api.get('/invoices', { params })) as unknown as ApiResponse<
      PaginatedResult<Invoice>
    >
    return res.data!
  },
  getById: async (id: number) => {
    const res = (await api.get(`/invoices/${id}`)) as unknown as ApiResponse<Invoice>
    return res.data!
  },
  generate: async (
    orderId: number,
    dueDaysOrPayload:
      | number
      | {
          due_days?: number
          due_date?: string
          customer_id?: number
          customer_name?: string
          billing_address?: string
          customer_tax_id?: string
          po_reference?: string
          payment_terms?: string
          discount_amount?: number
          additional_charges?: number
          notes?: string
          items?: {
            product_id?: number | null
            sku?: string
            product_name: string
            quantity: number
            unit_price: number
            tax_rate: number
          }[]
        } = 30
  ) => {
    const body =
      typeof dueDaysOrPayload === 'number'
        ? { order_id: orderId, due_days: dueDaysOrPayload }
        : { order_id: orderId, ...dueDaysOrPayload }
    const res = (await api.post('/invoices', body)) as unknown as ApiResponse<Invoice>
    return res.data!
  },
  pay: async (
    id: number,
    payload?: {
      amount?: number
      payment_method?: string
      reference_number?: string
      payment_date?: string
      notes?: string
    }
  ) => {
    const res = (await api.post(`/invoices/${id}/pay`, payload || {})) as unknown as ApiResponse<Invoice>
    return res.data!
  },
}

export const auditLogApi = {
  getAll: async (params?: {
    page?: number
    limit?: number
    entity_type?: string
    search?: string
  }) => {
    const res = (await api.get('/audit-logs', { params })) as unknown as ApiResponse<
      PaginatedResult<AuditLog>
    >
    return res.data!
  },
}

export const salesApi = {
  // Leads
  getLeads: async (params?: { status?: string; search?: string; sale_type?: string }) => {
    const res = (await api.get('/sales/leads', { params })) as unknown as ApiResponse<SalesLead[]>
    return res.data || []
  },
  createLead: async (data: Partial<SalesLead>) => {
    const res = (await api.post('/sales/leads', data)) as unknown as ApiResponse<SalesLead>
    return res.data!
  },
  updateLeadStatus: async (id: number, status: string, lostReason?: string) => {
    const res = (await api.put(`/sales/leads/${id}/status`, {
      status,
      lost_reason: lostReason,
    })) as unknown as ApiResponse<null>
    return res
  },

  // Field Visits
  getVisits: async () => {
    const res = (await api.get('/sales/visits')) as unknown as ApiResponse<SalesVisit[]>
    return res.data || []
  },
  createVisit: async (data: Partial<SalesVisit>) => {
    const res = (await api.post('/sales/visits', data)) as unknown as ApiResponse<SalesVisit>
    return res.data!
  },

  // Quotes
  getQuotes: async (params?: { approval_status?: string }) => {
    const res = (await api.get('/sales/quotes', { params })) as unknown as ApiResponse<SalesQuotation[]>
    return res.data || []
  },
  getQuoteById: async (id: number) => {
    const res = (await api.get(`/sales/quotes/${id}`)) as unknown as ApiResponse<SalesQuotation>
    return res.data!
  },
  createQuote: async (data: any) => {
    const res = (await api.post('/sales/quotes', data)) as unknown as ApiResponse<SalesQuotation>
    return res.data!
  },
  updateQuote: async (id: number, data: any) => {
    const res = (await api.put(`/sales/quotes/${id}`, data)) as unknown as ApiResponse<SalesQuotation>
    return res.data!
  },
  approveQuote: async (id: number, approved: boolean, remarks?: string) => {
    const res = (await api.post(`/sales/quotes/${id}/approve`, {
      approved,
      remarks,
    })) as unknown as ApiResponse<SalesQuotation>
    return res.data!
  },
  convertQuoteToSO: async (id: number) => {
    const res = (await api.post(`/sales/quotes/${id}/convert-so`)) as unknown as ApiResponse<{
      order_id: number
      order_number: string
      message: string
    }>
    return res.data!
  },

  // Tenders & Guarantees
  getTenders: async (params?: { status?: string; authority_type?: string }) => {
    const res = (await api.get('/sales/tenders', { params })) as unknown as ApiResponse<TenderRecord[]>
    return res.data || []
  },
  createTender: async (data: any) => {
    const res = (await api.post('/sales/tenders', data)) as unknown as ApiResponse<TenderRecord>
    return res.data!
  },
  updateTenderOutcome: async (id: number, data: any) => {
    const res = (await api.put(`/sales/tenders/${id}/outcome`, data)) as unknown as ApiResponse<null>
    return res
  },
  getGuarantees: async () => {
    const res = (await api.get('/sales/tenders/guarantees')) as unknown as ApiResponse<TenderGuarantee[]>
    return res.data || []
  },

  // SI Multi-Bid RFP Clusters
  getClusters: async () => {
    const res = (await api.get('/sales/rfp-clusters')) as unknown as ApiResponse<{
      clusters: SiRfpCluster[]
      analytics: {
        total_clusters: number
        deals_won: number
        clustered_hit_rate_pct: number
        total_raw_si_bids: number
        diluted_raw_hit_rate_pct: number
      }
    }>
    return res.data!
  },
  createCluster: async (data: any) => {
    const res = (await api.post('/sales/rfp-clusters', data)) as unknown as ApiResponse<any>
    return res.data!
  },
  updateClusterOutcome: async (id: number, data: { cluster_status: string; winning_si_name?: string }) => {
    const res = (await api.put(`/sales/rfp-clusters/${id}/outcome`, data)) as unknown as ApiResponse<any>
    return res.data!
  },
  deleteCluster: async (id: number) => {
    const res = (await api.delete(`/sales/rfp-clusters/${id}`)) as unknown as ApiResponse<any>
    return res.data!
  },

  // Milestones & Audit
  getOrderMilestones: async () => {
    const res = (await api.get('/sales/orders/milestones')) as unknown as ApiResponse<OrderWithMilestones[]>
    return res.data || []
  },
  getAuditPackage: async (orderId: number) => {
    const res = (await api.get(`/sales/orders/${orderId}/audit-package`)) as unknown as ApiResponse<any>
    return res.data!
  },
}

export const emailApi = {
  getSettings: async () => {
    const res = (await api.get('/email/settings')) as unknown as ApiResponse<EmailSetting[]>
    return res.data || []
  },
  createSetting: async (data: Partial<EmailSetting>) => {
    const res = (await api.post('/email/settings', data)) as unknown as ApiResponse<EmailSetting>
    return res.data!
  },
  updateSetting: async (id: number, data: Partial<EmailSetting>) => {
    const res = (await api.put(`/email/settings/${id}`, data)) as unknown as ApiResponse<EmailSetting>
    return res.data!
  },
  deleteSetting: async (id: number) => {
    const res = (await api.delete(`/email/settings/${id}`)) as unknown as ApiResponse<null>
    return res
  },
  testConnection: async (data: { setting_id?: number; host?: string; port?: number; encryption?: string; test_recipient?: string }) => {
    const res = (await api.post('/email/settings/test', data)) as unknown as ApiResponse<any>
    return res
  },
  getTemplates: async (params?: { category?: string; search?: string }) => {
    const res = (await api.get('/email/templates', { params })) as unknown as ApiResponse<EmailTemplate[]>
    return res.data || []
  },
  getTemplate: async (id: number) => {
    const res = (await api.get(`/email/templates/${id}`)) as unknown as ApiResponse<EmailTemplate>
    return res.data!
  },
  createTemplate: async (data: Partial<EmailTemplate>) => {
    const res = (await api.post('/email/templates', data)) as unknown as ApiResponse<EmailTemplate>
    return res.data!
  },
  updateTemplate: async (id: number, data: Partial<EmailTemplate>) => {
    const res = (await api.put(`/email/templates/${id}`, data)) as unknown as ApiResponse<EmailTemplate>
    return res.data!
  },
  deleteTemplate: async (id: number) => {
    const res = (await api.delete(`/email/templates/${id}`)) as unknown as ApiResponse<null>
    return res
  },
}

export const mastersApi = {
  // Countries
  getCountries: async (params?: { search?: string }) => {
    const res = (await api.get('/masters/countries', { params })) as unknown as ApiResponse<CountryMaster[]>
    return res.data || []
  },
  createCountry: async (data: Partial<CountryMaster>) => {
    const res = (await api.post('/masters/countries', data)) as unknown as ApiResponse<CountryMaster>
    return res.data!
  },
  updateCountry: async (id: number, data: Partial<CountryMaster>) => {
    const res = (await api.put(`/masters/countries/${id}`, data)) as unknown as ApiResponse<CountryMaster>
    return res.data!
  },
  deleteCountry: async (id: number) => {
    const res = (await api.delete(`/masters/countries/${id}`)) as unknown as ApiResponse<null>
    return res
  },

  // States
  getStates: async (params?: { search?: string; country_id?: number }) => {
    const res = (await api.get('/masters/states', { params })) as unknown as ApiResponse<StateMaster[]>
    return res.data || []
  },
  createState: async (data: Partial<StateMaster>) => {
    const res = (await api.post('/masters/states', data)) as unknown as ApiResponse<StateMaster>
    return res.data!
  },
  updateState: async (id: number, data: Partial<StateMaster>) => {
    const res = (await api.put(`/masters/states/${id}`, data)) as unknown as ApiResponse<StateMaster>
    return res.data!
  },
  deleteState: async (id: number) => {
    const res = (await api.delete(`/masters/states/${id}`)) as unknown as ApiResponse<null>
    return res
  },

  // Cities
  getCities: async (params?: { search?: string; state_id?: number }) => {
    const res = (await api.get('/masters/cities', { params })) as unknown as ApiResponse<CityMaster[]>
    return res.data || []
  },
  createCity: async (data: Partial<CityMaster>) => {
    const res = (await api.post('/masters/cities', data)) as unknown as ApiResponse<CityMaster>
    return res.data!
  },
  updateCity: async (id: number, data: Partial<CityMaster>) => {
    const res = (await api.put(`/masters/cities/${id}`, data)) as unknown as ApiResponse<CityMaster>
    return res.data!
  },
  deleteCity: async (id: number) => {
    const res = (await api.delete(`/masters/cities/${id}`)) as unknown as ApiResponse<null>
    return res
  },

  // Zones
  getZones: async (params?: { search?: string }) => {
    const res = (await api.get('/masters/zones', { params })) as unknown as ApiResponse<ZoneMaster[]>
    return res.data || []
  },
  createZone: async (data: Partial<ZoneMaster>) => {
    const res = (await api.post('/masters/zones', data)) as unknown as ApiResponse<ZoneMaster>
    return res.data!
  },
  updateZone: async (id: number, data: Partial<ZoneMaster>) => {
    const res = (await api.put(`/masters/zones/${id}`, data)) as unknown as ApiResponse<ZoneMaster>
    return res.data!
  },
  deleteZone: async (id: number) => {
    const res = (await api.delete(`/masters/zones/${id}`)) as unknown as ApiResponse<null>
    return res
  },

  // Couriers
  getCouriers: async (params?: { search?: string }) => {
    const res = (await api.get('/masters/couriers', { params })) as unknown as ApiResponse<CourierMaster[]>
    return res.data || []
  },
  createCourier: async (data: Partial<CourierMaster>) => {
    const res = (await api.post('/masters/couriers', data)) as unknown as ApiResponse<CourierMaster>
    return res.data!
  },
  updateCourier: async (id: number, data: Partial<CourierMaster>) => {
    const res = (await api.put(`/masters/couriers/${id}`, data)) as unknown as ApiResponse<CourierMaster>
    return res.data!
  },
  deleteCourier: async (id: number) => {
    const res = (await api.delete(`/masters/couriers/${id}`)) as unknown as ApiResponse<null>
    return res
  },

  // Postal Divisions
  getDivisions: async (params?: {
    page?: number
    limit?: number
    all?: number
    search?: string
    circle_name?: string
    state_id?: string | number
    zone_id?: string | number
    status?: string
  }) => {
    const res = (await api.get('/masters/divisions', { params })) as unknown as ApiResponse<
      PaginatedMasterResponse<PostalDivisionMaster> | PostalDivisionMaster[]
    >
    return res.data!
  },
  createDivision: async (data: Partial<PostalDivisionMaster>) => {
    const res = (await api.post('/masters/divisions', data)) as unknown as ApiResponse<PostalDivisionMaster>
    return res.data!
  },
  updateDivision: async (id: number, data: Partial<PostalDivisionMaster>) => {
    const res = (await api.put(`/masters/divisions/${id}`, data)) as unknown as ApiResponse<PostalDivisionMaster>
    return res.data!
  },
  deleteDivision: async (id: number) => {
    const res = (await api.delete(`/masters/divisions/${id}`)) as unknown as ApiResponse<null>
    return res
  },

  // Pincodes & Lookup
  lookupPincode: async (pincode: string) => {
    const res = (await api.get('/masters/pincodes/lookup', { params: { pincode } })) as unknown as ApiResponse<PincodeLookupResult>
    return res.data!
  },
  getPincodes: async (params?: {
    page?: number
    limit?: number
    search?: string
    state_id?: string | number
    city_id?: string | number
    zone_id?: string | number
    delivery_available?: string | number
    is_geo_verified?: string | number
    is_aps_defense?: string | number
    status?: string
  }) => {
    const res = (await api.get('/masters/pincodes', { params })) as unknown as ApiResponse<PaginatedMasterResponse<PincodeMaster>>
    return res.data!
  },
  createPincode: async (data: Partial<PincodeMaster>) => {
    const res = (await api.post('/masters/pincodes', data)) as unknown as ApiResponse<PincodeMaster>
    return res.data!
  },
  updatePincode: async (id: number, data: Partial<PincodeMaster>) => {
    const res = (await api.put(`/masters/pincodes/${id}`, data)) as unknown as ApiResponse<PincodeMaster>
    return res.data!
  },
  deletePincode: async (id: number) => {
    const res = (await api.delete(`/masters/pincodes/${id}`)) as unknown as ApiResponse<null>
    return res
  },

  // Post Offices / Localities
  getPostOffices: async (params?: {
    page?: number
    limit?: number
    search?: string
    pincode?: string
    state_id?: string | number
    city_id?: string | number
    office_type?: string
    delivery_status?: string
    is_geo_verified?: string | number
    status?: string
  }) => {
    const res = (await api.get('/masters/post-offices', { params })) as unknown as ApiResponse<PaginatedMasterResponse<PostOfficeMaster>>
    return res.data!
  },
  createPostOffice: async (data: Partial<PostOfficeMaster>) => {
    const res = (await api.post('/masters/post-offices', data)) as unknown as ApiResponse<PostOfficeMaster>
    return res.data!
  },
  updatePostOffice: async (id: number, data: Partial<PostOfficeMaster>) => {
    const res = (await api.put(`/masters/post-offices/${id}`, data)) as unknown as ApiResponse<PostOfficeMaster>
    return res.data!
  },
  deletePostOffice: async (id: number) => {
    const res = (await api.delete(`/masters/post-offices/${id}`)) as unknown as ApiResponse<null>
    return res
  },
}

export const inventoryApi = {
  getOverview: async () => {
    const res = (await api.get('/inventory/overview')) as unknown as ApiResponse<InventoryOverview>
    return res.data!
  },
  getWarehouses: async () => {
    const res = (await api.get('/inventory/warehouses')) as unknown as ApiResponse<WarehouseHub[]>
    return res.data || []
  },
  createWarehouse: async (data: Partial<WarehouseHub>) => {
    const res = (await api.post('/inventory/warehouses', data)) as unknown as ApiResponse<WarehouseHub>
    return res.data!
  },
  getBins: async (params?: { warehouse_id?: string | number; bin_type?: string; search?: string }) => {
    const res = (await api.get('/inventory/bins', { params })) as unknown as ApiResponse<InventoryBinStock[]>
    return res.data || []
  },
  adjustBin: async (data: {
    warehouse_id: number
    product_id: number
    bin_type: StockBinType
    quantity_delta: number
    weight_kg?: number
    remarks?: string
  }) => {
    const res = (await api.post('/inventory/bins/adjust', data)) as unknown as ApiResponse<InventoryBinStock>
    return res.data!
  },
  getRequests: async (params?: { status?: string }) => {
    const res = (await api.get('/inventory/requests', { params })) as unknown as ApiResponse<InventoryStockRequest[]>
    return res.data || []
  },
  createRequest: async (data: {
    warehouse_id: number
    product_id: number
    from_bin: StockBinType
    to_bin?: StockBinType
    request_type: string
    quantity_delta: number
    reason: string
  }) => {
    const res = (await api.post('/inventory/requests', data)) as unknown as ApiResponse<InventoryStockRequest>
    return res.data!
  },
  decideRequest: async (id: number, decision: 'APPROVE' | 'REJECT') => {
    const res = (await api.post(`/inventory/requests/${id}/decide`, { decision })) as unknown as ApiResponse<InventoryStockRequest>
    return res.data!
  },
  getSparesCustody: async (params?: { status?: string }) => {
    const res = (await api.get('/inventory/spares-custody', { params })) as unknown as ApiResponse<EngineerSparesCustody[]>
    return res.data || []
  },
  issueSpares: async (data: {
    warehouse_id: number
    product_id: number
    engineer_id: number
    issued_qty: number
    ticket_ref?: string
    notes?: string
  }) => {
    const res = (await api.post('/inventory/spares-custody', data)) as unknown as ApiResponse<EngineerSparesCustody>
    return res.data!
  },
  settleSpares: async (
    id: number,
    data: { consumed_delta: number; returned_good_delta: number; returned_repair_delta: number }
  ) => {
    const res = (await api.post(`/inventory/spares-custody/${id}/settle`, data)) as unknown as ApiResponse<EngineerSparesCustody>
    return res.data!
  },
  getFatInspections: async (params?: { status?: string }) => {
    const res = (await api.get('/inventory/fat', { params })) as unknown as ApiResponse<WarehouseFatInspection[]>
    return res.data || []
  },
  submitFatDecision: async (
    id: number,
    data: {
      decision: 'PASS' | 'FAIL'
      serial_number?: string
      certificate_ref?: string
      thd_pct?: number
      load_voltage?: string
      discharge_test_notes?: string
    }
  ) => {
    const res = (await api.post(`/inventory/fat/${id}/decide`, data)) as unknown as ApiResponse<WarehouseFatInspection>
    return res.data!
  },
  getDispatches: async (params?: { status?: string; search?: string }) => {
    const res = (await api.get('/inventory/dispatches', { params })) as unknown as ApiResponse<WarehouseDispatch[]>
    return res.data || []
  },
  createDispatch: async (data: Partial<WarehouseDispatch> & { product_id?: number }) => {
    const res = (await api.post('/inventory/dispatches', data)) as unknown as ApiResponse<WarehouseDispatch>
    return res.data!
  },
  scanSerialAndPack: async (id: number, data: { serial_number: string; scan_mode: 'SCAN' | 'MOBILE' | 'MANUAL' }) => {
    const res = (await api.post(`/inventory/dispatches/${id}/scan`, data)) as unknown as ApiResponse<WarehouseDispatch>
    return res.data!
  },
  assignCourierDispatch: async (
    id: number,
    data: {
      courier_id?: number
      courier_name?: string
      docket_lr_number: string
      vehicle_number?: string
      staging_dock?: string
      etd_date?: string
      eta_date?: string
      weight_kg?: number
    }
  ) => {
    const res = (await api.post(`/inventory/dispatches/${id}/dispatch`, data)) as unknown as ApiResponse<WarehouseDispatch>
    return res.data!
  },
  updateTrackingOrPod: async (
    id: number,
    data: { milestone_status?: string; location?: string; note?: string; pod_file_ref?: string; is_delayed?: boolean }
  ) => {
    const res = (await api.post(`/inventory/dispatches/${id}/tracking`, data)) as unknown as ApiResponse<WarehouseDispatch>
    return res.data!
  },
  getRateCards: async () => {
    const res = (await api.get('/inventory/rate-cards')) as unknown as ApiResponse<FreightRateCard[]>
    return res.data || []
  },
  saveRateCard: async (data: Partial<FreightRateCard>) => {
    const res = (await api.post('/inventory/rate-cards', data)) as unknown as ApiResponse<FreightRateCard>
    return res.data!
  },
  getFreightLedger: async (params?: { recon_status?: string; search?: string }) => {
    const res = (await api.get('/inventory/freight', { params })) as unknown as ApiResponse<FreightLedgerEntry[]>
    return res.data || []
  },
  saveFreightEntry: async (data: {
    lr_number: string
    courier_id?: number
    courier_name?: string
    transport_mode?: string
    origin_warehouse_id?: number
    destination_zone_id?: number
    chargeable_weight_kg: number
    billed_amount_inr: number
    allocation_method: 'EQUAL' | 'VALUE'
    linked_invoices: { invoice_number: string; contract_ref?: string; invoice_value: number }[]
    days_open?: number
    notes?: string
  }) => {
    const res = (await api.post('/inventory/freight', data)) as unknown as ApiResponse<FreightLedgerEntry>
    return res.data!
  },
  getClaims: async () => {
    const res = (await api.get('/inventory/claims')) as unknown as ApiResponse<TransitLossClaim[]>
    return res.data || []
  },
  getCarrierScorecards: async () => {
    const res = (await api.get('/inventory/claims/scorecard')) as unknown as ApiResponse<CarrierScorecard[]>
    return res.data || []
  },
  createClaim: async (data: Partial<TransitLossClaim>) => {
    const res = (await api.post('/inventory/claims', data)) as unknown as ApiResponse<TransitLossClaim>
    return res.data!
  },
  cfoWriteOffClaim: async (id: number, cfo_justification: string) => {
    const res = (await api.post(`/inventory/claims/${id}/write-off`, { cfo_justification })) as unknown as ApiResponse<TransitLossClaim>
    return res.data!
  },
  getExpenses: async () => {
    const res = (await api.get('/inventory/expenses')) as unknown as ApiResponse<WarehouseExpense[]>
    return res.data || []
  },
  createExpense: async (data: Partial<WarehouseExpense>) => {
    const res = (await api.post('/inventory/expenses', data)) as unknown as ApiResponse<WarehouseExpense>
    return res.data!
  },
  decideExpense: async (id: number, decision: 'APPROVE' | 'REJECT') => {
    const res = (await api.post(`/inventory/expenses/${id}/decide`, { decision })) as unknown as ApiResponse<WarehouseExpense>
    return res.data!
  },
  getAuditLedger: async (params?: {
    page?: number
    limit?: number
    product_id?: number | string
    warehouse_id?: number | string
    movement_type?: string
    direction?: string
    date_from?: string
    date_to?: string
    search?: string
  }) => {
    const res = (await api.get('/inventory/audit', { params })) as unknown as ApiResponse<InventoryAuditLedgerResponse>
    return res.data!
  },
  getAuditReconciliation: async () => {
    const res = (await api.get('/inventory/audit/reconciliation')) as unknown as ApiResponse<InventoryReconciliationRow[]>
    return res.data || []
  },
  reconcileAuditVariance: async (data: {
    product_id: number
    warehouse_id?: number | null
    mode: 'SYNC_CATALOG_FROM_BINS' | 'ADJUST_BIN_TO_CATALOG'
    reason: string
  }) => {
    const res = (await api.post('/inventory/audit/reconcile', data)) as unknown as ApiResponse<InventoryStockMovement>
    return res.data!
  },
  getCategories: async (params?: { status?: string; search?: string }) => {
    const res = (await api.get('/inventory/categories', { params })) as unknown as ApiResponse<ProductCategory[]>
    return res.data || []
  },
  createCategory: async (data: { name: string; code?: string; description?: string; status?: 'active' | 'inactive' }) => {
    const res = (await api.post('/inventory/categories', data)) as unknown as ApiResponse<ProductCategory>
    return res.data!
  },
  updateCategory: async (
    id: number,
    data: { name?: string; code?: string; description?: string; status?: 'active' | 'inactive' }
  ) => {
    const res = (await api.put(`/inventory/categories/${id}`, data)) as unknown as ApiResponse<ProductCategory>
    return res.data!
  },
  deleteCategory: async (id: number) => {
    const res = (await api.delete(`/inventory/categories/${id}`)) as unknown as ApiResponse<null>
    return res.data
  },
}

export const siteSettingsApi = {
  get: async () => {
    const res = (await api.get('/site-settings')) as unknown as ApiResponse<SiteSettings>
    return res.data!
  },
  update: async (data: Partial<SiteSettings>) => {
    const res = (await api.put('/site-settings', data)) as unknown as ApiResponse<SiteSettings>
    return res.data!
  },
}

export const tablePreferenceApi = {
  getAll: async (): Promise<Record<string, string[]>> => {
    const res = (await api.get('/user/table-preferences')) as unknown as ApiResponse<{
      preferences?: Record<string, string[]>
    }>
    return res.data?.preferences || {}
  },
  save: async (table_key: string, hidden_columns: string[]) => {
    const res = (await api.put('/user/table-preferences', { table_key, hidden_columns })) as unknown as ApiResponse<{
      table_key: string
      hidden_columns: string[]
    }>
    return res.data!
  },
}

export interface M4SupplyTypeMeta {
  label: string
  zero_value_opex: boolean
  po_exempt: boolean
  requires_cfo_epc: boolean
  accounting_treatment: string
  voucher_type: string
}

export const salesOrderM4Api = {
  getMetadata: async () => {
    const res = (await api.get('/sales/orders/m4/metadata')) as unknown as ApiResponse<{
      supply_types: Record<string, M4SupplyTypeMeta>
      states: { id: number; name: string; code: string }[]
      tally_online: boolean
    }>
    return res.data!
  },
  getAll: async (params?: { page?: number; limit?: number; status?: string; supply_type?: string; search?: string }) => {
    const res = (await api.get('/sales/orders/m4', { params })) as unknown as ApiResponse<
      PaginatedResult<Order> & {
        summary?: {
          total_orders: number
          on_hold_count: number
          zero_value_count: number
          solar_epc_count: number
          tally_pending_count: number
          watchlist_alerts: number
          tally_online: number
        }
      }
    >
    return res.data!
  },
  getById: async (id: number) => {
    const res = (await api.get(`/sales/orders/m4/${id}`)) as unknown as ApiResponse<Order>
    return res.data!
  },
  create: async (payload: {
    supply_type: SupplyType | string
    customer_id: number
    items: { product_id: number; quantity: number; unit_price?: number; target_site_code?: string; target_site_name?: string }[]
    discount_amount?: number
    place_of_supply_state_id?: number
    place_of_supply_state?: string
    place_of_supply_code?: string
    buyer_gstin?: string
    save_gstin_default?: boolean
    consignee_name?: string
    consignee_address?: string
    consignee_city?: string
    consignee_state?: string
    consignee_pincode?: string
    consignee_contact?: string
    consignee_phone?: string
    payment_terms?: string
    customer_po_number?: string
    customer_po_date?: string
    customer_po_file_name?: string
    customer_po_file_data?: string
    delivery_mode?: string
    installation_scope?: string
    has_buyback?: boolean
    buyback_old_equipment_model?: string
    buyback_qty?: number
    buyback_scrap_credit?: number
    buyback_notes?: string
    is_solar_epc?: boolean
    epc_milestones?: EpcMilestone[]
    is_zero_value_opex?: boolean
    manual_hold_reason?: string
    manual_hold_notes?: string
    notes?: string
  }) => {
    const res = (await api.post('/sales/orders/m4', payload)) as unknown as ApiResponse<Order>
    return res.data!
  },
  screenCredit: async (payload: {
    customer_id: number
    order_amount: number
    supply_type: string
    is_zero_value_opex?: boolean
  }) => {
    const res = (await api.post('/sales/orders/credit-screen', payload)) as unknown as ApiResponse<CreditScreeningResult>
    return res.data!
  },
  getCustomerStateGstins: async (customerId: number) => {
    const res = (await api.get(`/sales/customers/${customerId}/state-gstins`)) as unknown as ApiResponse<
      CustomerStateGstin[]
    >
    return res.data || []
  },
  saveCustomerStateGstin: async (
    customerId: number,
    payload: { state_code: string; state_name: string; gstin: string; is_default?: boolean }
  ) => {
    const res = (await api.post(`/sales/customers/${customerId}/state-gstins`, payload)) as unknown as ApiResponse<
      CustomerStateGstin[]
    >
    return res.data || []
  },
  generateRecurring: async (payload?: { billing_period?: string; source_order_id?: number }) => {
    const res = (await api.post('/sales/orders/m4/recurring/generate', payload || {})) as unknown as ApiResponse<{
      billing_period: string
      created_count: number
      skipped_count: number
      orders: Order[]
      message: string
    }>
    return res.data!
  },
  cfoOverride: async (orderId: number, reason: string) => {
    const res = (await api.post(`/sales/orders/${orderId}/cfo-override`, { reason })) as unknown as ApiResponse<Order>
    return res.data!
  },
  placeHold: async (orderId: number, hold_reason: string, hold_notes: string) => {
    const res = (await api.post(`/sales/orders/${orderId}/hold`, { hold_reason, hold_notes })) as unknown as ApiResponse<Order>
    return res.data!
  },
  releaseHold: async (orderId: number, payload?: { customer_po_number?: string; notes?: string }) => {
    const res = (await api.post(`/sales/orders/${orderId}/release-hold`, payload || {})) as unknown as ApiResponse<Order>
    return res.data!
  },
  getSlaWatchlist: async (params?: { page?: number; limit?: number }) => {
    const res = (await api.get('/sales/orders/sla-watchlist', { params })) as unknown as ApiResponse<PaginatedResult<Order>>
    return res.data!
  },
  getTallyOutbox: async (params?: { page?: number; limit?: number; sync_status?: string }) => {
    const res = (await api.get('/sales/orders/tally-outbox', { params })) as unknown as ApiResponse<
      PaginatedResult<SoTallySyncQueueItem> & {
        tally_online: boolean
        stats: {
          queued_count: number
          retrying_count: number
          synced_count: number
          failed_count: number
        }
      }
    >
    return res.data!
  },
  toggleTallyOnline: async (tally_online: boolean) => {
    const res = (await api.post('/sales/orders/tally-outbox/toggle', { tally_online })) as unknown as ApiResponse<{
      tally_online: boolean
    }>
    return res.data!
  },
  flushTallyOutbox: async () => {
    const res = (await api.post('/sales/orders/tally-outbox/flush')) as unknown as ApiResponse<{
      tally_online: boolean
      processed_count: number
      synced_count: number
      retried_count: number
      message: string
    }>
    return res.data!
  },
  getOpexAllocations: async (params?: { page?: number; limit?: number; supply_type?: string }) => {
    const res = (await api.get('/sales/orders/opex-allocations', { params })) as unknown as ApiResponse<
      PaginatedResult<SoAssetAllocation>
    >
    return res.data!
  },
}

export const ss8Api = {
  getMetrics: async (params?: { branch?: string }) => {
    const res = (await api.get('/ss8/metrics', { params })) as unknown as ApiResponse<{
      metrics: Ss8MetricItem[]
      by_code: Record<string, Ss8MetricItem>
    }>
    return res.data!
  },
  upsertMetric: async (data: Partial<Ss8MetricItem>) => {
    const res = (await api.post('/ss8/metrics', data)) as unknown as ApiResponse<Ss8MetricItem>
    return res.data!
  },
  getCockpit: async (roleType: 'owner' | 'coo' | string, params?: { branch?: string }) => {
    const res = (await api.get(`/ss8/cockpits/${roleType}`, { params })) as unknown as ApiResponse<Ss8CockpitResponse>
    return res.data!
  },
  saveLayoutPanel: async (
    layoutId: string | null,
    data: {
      panel_title: string
      widget_type: string
      bound_metric_code: string
      role_type?: string
      panel_code?: string
      grid_position?: { col: number; row: number; span: number }
      config?: Record<string, any>
      refresh_interval_sec?: number
      is_active?: boolean
    }
  ) => {
    const res = layoutId
      ? ((await api.put(`/ss8/layouts/${layoutId}`, data)) as unknown as ApiResponse<any>)
      : ((await api.post('/ss8/layouts', data)) as unknown as ApiResponse<any>)
    return res.data!
  },
  listReportViews: async (params?: { base_query_id?: string }) => {
    const res = (await api.get('/ss8/reports/views', { params })) as unknown as ApiResponse<{
      views: Ss8ReportSavedView[]
      base_queries: { id: string; label: string; subtitle: string; count: number }[]
      filter_options: { states: string[]; warehouses: { id: number; code: string; name: string }[] }
    }>
    return res.data!
  },
  saveReportView: async (data: {
    view_id?: string
    view_name: string
    description?: string
    report_code: string
    base_query_id: string
    filter_criteria: Record<string, any>
    grouping_columns?: string[]
    export_schedule_cron?: string
    notification_channel?: string
    recipients?: string[]
  }) => {
    const res = (await api.post('/ss8/reports/views', data)) as unknown as ApiResponse<Ss8ReportSavedView>
    return res.data!
  },
  deleteReportView: async (viewId: string) => {
    const res = (await api.delete(`/ss8/reports/views/${viewId}`)) as unknown as ApiResponse<any>
    return res.data!
  },
  runReport: async (params: {
    view_id?: string
    code?: string
    base_query_id?: string
    mode?: string
    search?: string
    branch?: string
    date_from?: string
    date_to?: string
    page?: number
    limit?: number
    export?: 'csv'
  }) => {
    const res = (await api.get('/ss8/reports/run', { params })) as unknown as ApiResponse<Ss8ReportRunResult>
    return res.data!
  },
  dispatchReport: async (data: { view_id?: string; report_code?: string; channel?: string; recipients?: string }) => {
    const res = (await api.post('/ss8/reports/dispatch', data)) as unknown as ApiResponse<any>
    return res.data!
  },
  getDispatchLogs: async (limit = 20) => {
    const res = (await api.get('/ss8/dispatch-logs', { params: { limit } })) as unknown as ApiResponse<{
      logs: Ss8DispatchLog[]
    }>
    return res.data?.logs || []
  },
  getWhatsAppBriefing: async (params?: { branch?: string }) => {
    const res = (await api.get('/ss8/whatsapp-briefing', { params })) as unknown as ApiResponse<Ss8WhatsAppBriefing>
    return res.data!
  },
  sendWhatsAppBriefing: async (data?: { branch?: string; recipients?: string }) => {
    const res = (await api.post('/ss8/whatsapp-briefing/send', data || {})) as unknown as ApiResponse<any>
    return res.data!
  },
}

export const telemetryApi = {
  getOverview: async () => {
    const res = (await api.get('/telemetry/overview')) as unknown as ApiResponse<TelemetryOverviewStats>
    return res.data!
  },
  verifyAuditChain: async () => {
    const res = (await api.get('/audit-logs/verify')) as unknown as ApiResponse<AuditChainVerificationResult>
    return res.data!
  },
  getApiLogs: async (params?: { page?: number; limit?: number; method?: string; status_band?: string; search?: string }) => {
    const res = (await api.get('/telemetry/api-logs', { params })) as unknown as ApiResponse<PaginatedResult<ApiAccessLogEntry>>
    return res.data!
  },
  getUiEvents: async (params?: { page?: number; limit?: number; event_type?: string; search?: string }) => {
    const res = (await api.get('/telemetry/ui-events', { params })) as unknown as ApiResponse<PaginatedResult<UiTelemetryEventEntry>>
    return res.data!
  },
  getDownloadLogs: async (params?: { page?: number; limit?: number; download_type?: string; search?: string }) => {
    const res = (await api.get('/telemetry/downloads', { params })) as unknown as ApiResponse<PaginatedResult<DownloadAuditLogEntry>>
    return res.data!
  },
  recordDownload: async (data: {
    source_screen: string
    download_type: string
    reference_code?: string
    filename: string
    file_format: string
    row_or_byte_count: number
    filters?: Record<string, any>
  }) => {
    const res = (await api.post('/telemetry/downloads', data)) as unknown as ApiResponse<{ id: number }>
    return res.data
  },
}

export const siteAssetApi = {
  getFormMetadata: async () => {
    const res = (await api.get('/sites/form-metadata')) as unknown as ApiResponse<{
      asset_categories: { id: number; name: string }[]
      asset_specs: { id: number; category_id: number; name: string; company_name?: string; price?: number }[]
      branches: { id: number; name: string; phone?: string }[]
      states: { id: number; name: string; branch_id?: number }[]
      customers: { id: number; name: string; company?: string; email?: string; phone?: string; tax_number?: string; address?: string; pincode?: string }[]
      salespersons: { id: number; name: string; role_type?: string }[]
    }>
    return res.data!
  },
  lookupAtm: async (code: string) => {
    const res = (await api.get('/sites/lookup-atm', { params: { code } })) as unknown as ApiResponse<{
      found: boolean
      source: string | null
      site: Record<string, any> | null
    }>
    return res.data!
  },
  listSites: async (params?: { page?: number; limit?: number; search?: string; coverage_type?: string }) => {
    const res = (await api.get('/sites', { params })) as unknown as ApiResponse<PaginatedResult<CustomerSite>>
    return res.data!
  },
  getSite: async (id: number) => {
    const res = (await api.get(`/sites/${id}`)) as unknown as ApiResponse<{
      site: CustomerSite
      in_warranty_assets: SiteAsset[]
      out_warranty_assets: SiteAsset[]
      engineer_mappings: SiteEngineerMapping[]
    }>
    return res.data!
  },
  createSite: async (data: Partial<CustomerSite>) => {
    const res = (await api.post('/sites', data)) as unknown as ApiResponse<any>
    return res.data!
  },
  toggleSiteActive: async (id: number) => {
    const res = (await api.post(`/sites/${id}/toggle-active`)) as unknown as ApiResponse<any>
    return res.data!
  },
  addAsset: async (siteId: number, data: Partial<SiteAsset>) => {
    const res = (await api.post(`/sites/${siteId}/assets`, data)) as unknown as ApiResponse<SiteAsset>
    return res.data!
  },
  assignEngineer: async (siteId: number, data: { engineer_user_id: number; role_tag?: string; distance_km?: number }) => {
    const res = (await api.post(`/sites/${siteId}/engineers`, data)) as unknown as ApiResponse<SiteEngineerMapping[]>
    return res.data!
  },
  bulkImport: async (rows: Record<string, any>[], filename: string, atomic_rollback = true) => {
    const res = (await api.post('/sites/bulk-import', { rows, filename, atomic_rollback })) as unknown as ApiResponse<{
      batch_id: number
      status: string
      total_rows: number
      inserted_rows: number
      failed_rows: number
      errors: { row: number; error: string }[]
    }>
    return res.data!
  },
  listTempSites: async (params?: { page?: number; limit?: number; status?: string; bucket?: string; search?: string }) => {
    const res = (await api.get('/temp-sites', { params })) as unknown as ApiResponse<
      PaginatedResult<TempSiteRecord> & {
        analytics: {
          total_count: number
          open_count: number
          converted_count: number
          conversion_yield_pct: number
          bucket_8_15: number
          bucket_16_plus: number
          total_cost_to_serve: number
          total_dues_collected: number
        }
      }
    >
    return res.data!
  },
  createTempSite: async (data: Partial<TempSiteRecord>) => {
    const res = (await api.post('/temp-sites', data)) as unknown as ApiResponse<TempSiteRecord>
    return res.data!
  },
  convertTempSite: async (id: number, data: { customer_id: number; site_code?: string; coverage_type?: string; po_number?: string }) => {
    const res = (await api.post(`/temp-sites/${id}/convert`, data)) as unknown as ApiResponse<any>
    return res.data!
  },
  closeTempSite: async (id: number, data: { closure_reason_code: string; dues_collected_inr?: number; closure_notes?: string }) => {
    const res = (await api.post(`/temp-sites/${id}/close`, data)) as unknown as ApiResponse<any>
    return res.data!
  },
}

export const approvalApi = {
  listInbox: async (params?: { page?: number; limit?: number; chain_code?: string; status?: string; sort_by?: string; search?: string }) => {
    const res = (await api.get('/approvals', { params })) as unknown as ApiResponse<
      PaginatedResult<ApprovalRequestItem> & {
        stats: {
          open_count: number
          breach_7d_count: number
          escalated_count: number
          approved_count: number
          active_hr_leaves_today: number
        }
      }
    >
    return res.data!
  },
  showRequest: async (requestId: string) => {
    const res = (await api.get(`/approvals/${requestId}`)) as unknown as ApiResponse<ApprovalRequestItem>
    return res.data!
  },
  submitRequest: async (data: {
    chain_code: string
    entity_type?: string
    entity_id?: string
    entity_ref?: string
    subject: string
    monetary_value_inr?: number
    remarks?: string
    diff_payload?: { old?: Record<string, any>; new?: Record<string, any> }
  }) => {
    const res = (await api.post('/approvals', data)) as unknown as ApiResponse<ApprovalRequestItem>
    return res.data!
  },
  decideRequest: async (requestId: string, decision: 'APPROVE' | 'REJECT', remarks?: string) => {
    const res = (await api.post(`/approvals/${requestId}/decide`, { decision, remarks })) as unknown as ApiResponse<ApprovalRequestItem>
    return res.data!
  },
  escalateTimeouts: async () => {
    const res = (await api.post('/approvals/escalate-timeouts')) as unknown as ApiResponse<{
      escalated_count: number
      red_breach_7d_flagged: number
      evaluated_at: string
    }>
    return res.data!
  },
  listChains: async () => {
    const res = (await api.get('/approvals/chains')) as unknown as ApiResponse<{ chains: ApprovalChain[] }>
    return res.data?.chains || []
  },
  updateChain: async (chainCode: string, data: { escalation_sla_hours: number; hard_breach_days: number; is_active: boolean }) => {
    const res = (await api.put(`/approvals/chains/${chainCode}`, data)) as unknown as ApiResponse<ApprovalChain>
    return res.data!
  },
  listLeaves: async () => {
    const res = (await api.get('/approvals/leaves')) as unknown as ApiResponse<{ leaves: HrLeaveEntry[] }>
    return res.data?.leaves || []
  },
  saveLeave: async (data: { user_id: number; delegate_user_id?: number; leave_from: string; leave_to: string; leave_type: string }) => {
    const res = (await api.post('/approvals/leaves', data)) as unknown as ApiResponse<HrLeaveEntry>
    return res.data!
  },
}

export const serviceTicketApi = {
  list: async (params?: {
    page?: number
    limit?: number
    status?: string
    source_channel?: string
    customer_status?: string
    priority?: string
    assigned_to?: number | string
    category_id?: number | string
    search?: string
  }) => {
    const res = (await api.get('/service-tickets', { params })) as unknown as ApiResponse<ServiceTicketListResponse>
    return res.data!
  },
  unresolved: async () => {
    const res = (await api.get('/service-tickets/unresolved')) as unknown as ApiResponse<ServiceTicket[]>
    return res.data || []
  },
  getById: async (id: number) => {
    const res = (await api.get(`/service-tickets/${id}`)) as unknown as ApiResponse<ServiceTicket>
    return res.data!
  },
  getHistory: async (id: number) => {
    const res = (await api.get(`/service-tickets/${id}/history`)) as unknown as ApiResponse<ServiceTicketHistoryItem[]>
    return res.data || []
  },
  create: async (payload: CreateServiceTicketPayload) => {
    const res = (await api.post('/service-tickets', payload)) as unknown as ApiResponse<ServiceTicket>
    return { ticket: res.data!, message: res.message, status: res.status }
  },
  linkCustomer: async (id: number, customer_id: number, remarks?: string) => {
    const res = (await api.post(`/service-tickets/${id}/link-customer`, {
      customer_id,
      remarks,
    })) as unknown as ApiResponse<ServiceTicket>
    return res.data!
  },
  assign: async (id: number, assigned_to: number, remarks?: string) => {
    const res = (await api.post(`/service-tickets/${id}/assign`, {
      assigned_to,
      remarks,
    })) as unknown as ApiResponse<ServiceTicket>
    return res.data!
  },
  updateStatus: async (id: number, status: string, remarks?: string) => {
    const res = (await api.patch(`/service-tickets/${id}/status`, {
      status,
      remarks,
    })) as unknown as ApiResponse<ServiceTicket>
    return res.data!
  },
  addNote: async (id: number, remarks: string) => {
    const res = (await api.post(`/service-tickets/${id}/notes`, {
      remarks,
    })) as unknown as ApiResponse<ServiceTicket>
    return res.data!
  },
  uploadAttachment: async (id: number, file: File) => {
    const formData = new FormData()
    formData.append('file', file)
    const res = (await api.post(`/service-tickets/${id}/attachments`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })) as unknown as ApiResponse<ServiceTicketAttachmentItem>
    return res.data!
  },
  downloadAttachmentBlob: async (id: number, attachmentId: number) => {
    const response = await api.get(`/service-tickets/${id}/attachments/${attachmentId}/download`, {
      responseType: 'blob',
    })
    return response as unknown as Blob
  },
  listCategories: async (activeOnly = false) => {
    const res = (await api.get('/service-categories', {
      params: activeOnly ? { active_only: '1' } : undefined,
    })) as unknown as ApiResponse<ServiceCategory[]>
    return res.data || []
  },
}
