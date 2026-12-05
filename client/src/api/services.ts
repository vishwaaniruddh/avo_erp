import { api } from './client'
import type {
  ApiResponse,
  ArchetypeRole,
  AuditLog,
  CityMaster,
  CountryMaster,
  CourierMaster,
  Customer,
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
  getMetrics: async () => {
    const res = (await api.get('/dashboard')) as unknown as ApiResponse<{
      kpis: {
        total_revenue: number
        pending_approvals: number
        low_stock_count: number
        total_orders: number
      }
      status_distribution: { status: string; count: number }[]
      category_breakdown: {
        category: string
        item_count: number
        total_stock: number
        inventory_value: number
      }[]
      recent_invoices: Invoice[]
      low_stock_items: Product[]
    }>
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
  update: async (id: number, data: Partial<Product>) => {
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
