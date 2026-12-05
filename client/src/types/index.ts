export type UserRole = 'admin' | 'manager' | 'accountant' | 'sales_rep' | 'inventory_clerk'

export type RoleType =
  | 'Executive'
  | 'Finance'
  | 'Sales'
  | 'Service Field'
  | 'Service Desk'
  | 'Repair'
  | 'Operations/Warehouse'
  | 'Project'
  | 'Admin'
  | 'Customer'

export type ScopeType = 'own' | 'region' | 'branch' | 'global'
export type LevelType = 'L1' | 'L2' | 'L3'

export interface User {
  id: number
  name: string
  username?: string | null
  email: string
  temp_password?: string | null
  role: UserRole
  role_type: RoleType
  scope: ScopeType
  level: LevelType
  designation: string
  region?: string
  branch?: string
  department?: string
  phone?: string | null
  emp_code?: string | null
  legacy_login_id?: number | null
  legacy_engg_id?: number | null
  legacy_designation?: string | null
  is_active?: number | boolean
  reporting_manager_id?: number | null
  reporting_manager_name?: string | null
  avatar?: string
  created_at?: string
  effective_scope?: EffectiveScope
}

export type UserScopeMode = 'global' | 'territory' | 'own_only' | 'own_and_territory'

export interface EffectiveScope {
  is_global: boolean
  scope_mode: UserScopeMode
  include_own: boolean
  has_explicit_rules: boolean
  effective_zone_ids: number[]
  effective_state_ids: number[]
  effective_city_ids: number[]
  zone_names: string[]
  state_names: string[]
  city_names: string[]
}

export interface UserDataScopeConfig {
  user_id: number
  module_key: string
  scope_mode: UserScopeMode
  is_admin_override: boolean
  zone_ids: number[]
  state_ids: number[]
  city_ids: number[]
  effective: EffectiveScope
}

export interface UserScopeSummary {
  user_id: number
  scope_mode: UserScopeMode
  zone_count: number
  state_count: number
  city_count: number
  summary_label: string
}

export interface ArchetypeRole {
  title: string
  role_type: RoleType
  scope: ScopeType
  level: LevelType
  department: string
  sample_name: string
  email: string
}

export interface PermissionMatrixItem {
  id: number
  role_type: RoleType
  min_level: LevelType
  module_key: string
  module_name: string
  can_view: number
  can_create: number
  can_edit: number
  can_approve: number
  can_delete: number
}

export interface RfpBid {
  id: number
  rfp_number: string
  normalized_rfp: string
  rfp_title: string
  end_client: string
  integrator_name: string
  salesperson_id: number
  salesperson_name: string
  quote_amount: number
  cost_amount: number
  est_margin_pct: number
  status: string
  silent_link_id?: string | null
  created_at: string
}

export interface ScrapRecord {
  id: number
  material_type: string
  weight_kg: number
  serial_number?: string
  defect_reason: string
  warehouse_branch: string
  operator_id: number
  operator_name: string
  est_recovery_value: number
  created_at: string
}

export interface Product {
  id: number
  sku: string
  name: string
  description?: string
  category: string
  cost_price: number
  selling_price: number
  tax_rate: number
  stock_quantity: number
  reorder_level: number
  unit: string
  created_at: string
  updated_at: string
}

export interface Customer {
  id: number
  name: string
  company?: string
  email: string
  phone?: string
  tax_number?: string
  credit_limit: number
  outstanding_balance: number
  address?: string
  pincode?: string | null
  zone_id?: number | null
  state_id?: number | null
  city_id?: number | null
  zone_name?: string | null
  state_name?: string | null
  city_name?: string | null
  created_at: string
}

export interface OrderItem {
  id?: number
  order_id?: number
  product_id: number
  product_name: string
  sku: string
  quantity: number
  unit_price: number
  tax_rate: number
  tax_amount: number
  line_total: number
  target_site_code?: string | null
  target_site_name?: string | null
}

export type OrderStatus = 'draft' | 'pending_approval' | 'approved' | 'on_hold' | 'rejected' | 'invoiced'

export type SupplyType =
  | 'New_Equipment'
  | 'Rental_Opex'
  | 'Standby_Buffer'
  | 'Branch_Transfer'
  | 'Recurring_AMC'
  | 'Solar_EPC'

export interface SlaMetrics {
  gross_age_days: number
  hold_days: number
  active_hold_days: number
  net_operating_aging_days: number
  sla_watchlist: boolean
}

export interface EpcMilestone {
  stage: string
  percent: number
  trigger_event: string
}

export interface SoBuybackCommitment {
  id: number
  order_id: number
  old_equipment_model: string
  buyback_qty: number
  scrap_credit_amount: number
  custody_status: string
  pickup_notes?: string | null
}

export interface SoHoldPeriod {
  id: number
  order_id: number
  hold_reason: string
  hold_notes?: string | null
  started_at: string
  released_at?: string | null
  released_by_name?: string | null
  created_by_name?: string | null
}

export interface SoTallySyncQueueItem {
  id: number
  order_id: number
  order_number: string
  customer_name?: string
  supply_type?: string
  grand_total?: number
  buyer_gstin?: string
  voucher_type: string
  xml_payload: string
  sync_status: 'queued' | 'retrying' | 'synced' | 'failed'
  retry_count: number
  next_retry_at?: string | null
  last_error?: string | null
  tally_voucher_ref?: string | null
  synced_at?: string | null
  created_at: string
}

export interface SoAssetAllocation {
  id: number
  order_id: number
  order_number: string
  customer_id: number
  customer_name: string
  supply_type: string
  product_id: number
  product_name: string
  sku: string
  quantity: number
  unit_cost_value: number
  accounting_treatment: string
  target_site_code?: string | null
  target_site_name?: string | null
  allocation_status: string
  order_status?: string
  commercial_invoice_value?: number
  allocated_at: string
}

export interface CustomerStateGstin {
  id: number
  customer_id: number
  state_code: string
  state_name: string
  gstin: string
  is_default: number
  updated_at?: string
}

export interface CreditScreeningResult {
  customer_id: number
  customer_name: string
  customer_company?: string
  supply_type: SupplyType | string
  is_zero_value_opex: boolean
  credit_limit: number
  current_outstanding: number
  overdue_amount: number
  overdue_invoice_count: number
  overdue_invoices: {
    id: number
    invoice_number: string
    due_date: string
    balance_due: number
    days_overdue: number
  }[]
  order_amount: number
  projected_exposure: number
  excess_amount: number
  utilization_pct: number
  has_overdue: boolean
  breaches_limit: boolean
  screening_result: 'Cleared' | 'Bypassed_Opex' | 'On_Hold_Credit' | 'On_Hold_Overdue' | 'On_Hold_EPC'
  credit_check_status: string
  hold_reason?: string | null
  blocking_reason?: string | null
  requires_cfo_override: boolean
}

export interface Order {
  id: number
  order_number: string
  customer_id: number
  customer_name: string
  status: OrderStatus
  subtotal: number
  tax_amount: number
  discount_amount: number
  grand_total: number
  created_by_id: number
  created_by_name: string
  approved_by_id?: number | null
  approved_by_name?: string | null
  notes?: string
  rejection_reason?: string
  created_at: string
  updated_at: string
  items?: OrderItem[]
  supply_type?: SupplyType | string
  is_zero_value_opex?: number | boolean
  source_quotation_id?: number | null
  source_quotation_number?: string | null
  place_of_supply_state_id?: number | null
  place_of_supply_state?: string | null
  place_of_supply_code?: string | null
  buyer_gstin?: string | null
  consignee_name?: string | null
  consignee_address?: string | null
  consignee_city?: string | null
  consignee_state?: string | null
  consignee_pincode?: string | null
  consignee_contact?: string | null
  consignee_phone?: string | null
  payment_terms?: string | null
  customer_po_number?: string | null
  customer_po_date?: string | null
  customer_po_file_name?: string | null
  po_verified?: number | boolean
  delivery_mode?: string | null
  installation_scope?: string | null
  has_buyback?: number | boolean
  is_solar_epc?: number | boolean
  epc_milestones?: EpcMilestone[]
  cfo_epc_approved_by?: string | null
  cfo_epc_approved_at?: string | null
  credit_check_status?: string | null
  credit_limit_snapshot?: number
  outstanding_snapshot?: number
  overdue_amount_snapshot?: number
  projected_exposure?: number
  cfo_override_by_name?: string | null
  cfo_override_reason?: string | null
  cfo_override_hash?: string | null
  cfo_override_at?: string | null
  is_on_hold?: number | boolean
  hold_reason?: string | null
  hold_started_at?: string | null
  total_hold_days?: number
  tally_sync_status?: string | null
  released_for_dispatch?: number | boolean
  released_at?: string | null
  recurring_source_ref?: string | null
  sla?: SlaMetrics
  buyback?: SoBuybackCommitment | null
  hold_periods?: SoHoldPeriod[]
  tally_queue?: SoTallySyncQueueItem[]
  asset_allocations?: SoAssetAllocation[]
  live_credit_screening?: CreditScreeningResult
}

export interface InvoicePayment {
  id: number
  receipt_number: string
  invoice_id: number
  customer_id: number
  amount: number
  payment_type: 'FULL' | 'PARTIAL' | 'FINAL'
  payment_method: string
  reference_number?: string | null
  payment_date: string
  notes?: string | null
  recorded_by_id?: number | null
  recorded_by_name: string
  created_at: string
}

export interface Invoice {
  id: number
  invoice_number: string
  order_id: number
  customer_id: number
  customer_name: string
  subtotal: number
  tax_amount: number
  discount_amount?: number
  additional_charges?: number
  total_amount: number
  paid_amount?: number
  balance_due?: number
  payment_count?: number
  status: 'unpaid' | 'partially_paid' | 'paid' | 'overdue'
  due_date: string
  checksum: string
  billing_address?: string | null
  customer_tax_id?: string | null
  po_reference?: string | null
  payment_terms?: string | null
  last_payment_method?: string | null
  last_payment_reference?: string | null
  issued_at: string
  paid_at?: string | null
  notes?: string
  order?: Order
  customer?: Customer
  items?: OrderItem[]
  payments?: InvoicePayment[]
}

export interface AuditLog {
  id: number
  user_id?: number
  user_name: string
  user_role: string
  action: string
  entity_type: string
  entity_id: string
  old_values?: string | null
  new_values?: string | null
  ip_address: string
  created_at: string
}

export interface PaginationMeta {
  total: number
  page: number
  limit: number
  total_pages: number
}

export interface PaginatedResult<T> {
  data: T[]
  pagination: PaginationMeta
}

export interface ApiResponse<T = any> {
  success: boolean
  status: number
  message: string
  data?: T
  errors?: any
}

// =============================================================================
// MODULE 06 / 09: SALES, MARKETING, TENDER & BID PLATFORM
// =============================================================================

export interface SalesLead {
  id: number
  lead_number: string
  company_name: string
  contact_person: string
  contact_email?: string | null
  contact_phone: string
  city?: string
  state?: string
  region: string
  sale_type: 'Distributor_Dealer' | 'SI_Bid' | 'Direct_Bid' | 'End_Customer'
  product_class: string
  estimated_value: number
  source: string
  assigned_to_user_id: number
  salesperson_name?: string
  salesperson_email?: string
  status: 'New' | 'Contacted' | 'Qualified' | 'Quoted' | 'Negotiation' | 'Won' | 'Lost'
  lost_reason?: string | null
  quotes_count?: number
  quote_numbers?: string
  created_at: string
  updated_at: string
}

export interface SalesVisit {
  id: number
  lead_id?: number | null
  customer_name: string
  salesperson_id: number
  salesperson_name?: string
  visit_date: string
  check_in_time: string
  check_out_time?: string | null
  latitude?: number | null
  longitude?: number | null
  location_name?: string | null
  contact_person_met: string
  discussion_notes?: string
  next_follow_up?: string | null
  created_at: string
}

export interface QuotationItem {
  id?: number
  quotation_id?: number
  product_id?: number | null
  product_name: string
  product_sku?: string
  warranty_terms?: string
  extended_warranty?: string
  extended_warranty_price?: number
  quantity: number
  unit_cost_price: number
  unit_msp_floor: number
  quoted_unit_price: number
  total_price: number
}

export interface SalesQuotation {
  id: number
  quote_number: string
  quote_date?: string
  lead_id?: number | null
  lead_number?: string | null
  lead_company_name?: string | null
  customer_name: string
  contact_person?: string | null
  contact_phone?: string | null
  contact_email?: string | null
  sale_type: 'Distributor_Dealer' | 'SI_Bid' | 'Direct_Bid' | 'End_Customer'
  salesperson_id: number
  salesperson_name?: string
  version: string
  subtotal_amount: number
  discount_amount: number
  discount_input?: string
  installation_charges?: number
  amc_charges?: number
  total_cost_price: number
  total_msp_floor: number
  final_quote_amount: number
  gross_margin_percent: number
  is_below_msp: number
  msp_shortfall_amount: number
  approval_status: 'Draft' | 'Auto_Approved' | 'Pending_VP_Approval' | 'Approved' | 'Rejected'
  converted_order_id?: number | null
  converted_order_number?: string | null
  approved_by_user_id?: number | null
  approved_by_name?: string | null
  approval_remarks?: string | null
  valid_until?: string
  created_at: string
  items?: QuotationItem[]
}

export interface TenderGuarantee {
  id: number
  tender_id: number
  tender_ref_no?: string
  issuing_authority?: string
  tender_title?: string
  guarantee_type: 'EMD_FDR' | 'EMD_BG' | 'PBG'
  amount: number
  issuing_bank: string
  bg_number?: string
  effective_date: string
  expiry_date: string
  claim_expiry_date: string
  status: 'Active' | 'Expired' | 'Claimed' | 'Released'
  days_remaining?: number
  alert_status?: 'NORMAL' | 'CAUTION_30D' | 'WARNING_15D' | 'CRITICAL_7D' | 'EXPIRED'
  release_date?: string | null
  created_at: string
}

export interface TenderRecord {
  id: number
  tender_ref_no: string
  issuing_authority: string
  authority_type: 'PSU' | 'Central_Govt' | 'State_Govt' | 'Defense' | 'Banking' | 'Private'
  tender_title: string
  estimated_value: number
  published_date: string
  bid_submission_deadline: string
  quote_strategy: 'Direct_AVO' | 'Pass_To_Dealer'
  allocated_dealer_name?: string | null
  assigned_officer_id: number
  assigned_officer_name?: string
  status: 'Identified' | 'Under_Review' | 'Bid_Submitted' | 'Technical_Eval' | 'Financial_Eval' | 'Awarded' | 'Lost' | 'Dropped'
  l1_vendor_name?: string | null
  l1_price?: number | null
  avo_quoted_price?: number | null
  outcome_remarks?: string | null
  created_at: string
  guarantees?: TenderGuarantee[]
}

export interface SiRfpBid {
  id: number
  cluster_id: number
  si_company_name: string
  quotation_id?: number | null
  salesperson_name: string
  quoted_amount: number
  bid_status: 'Submitted' | 'Disqualified' | 'L1' | 'L2_Plus'
}

export interface SiRfpCluster {
  id: number
  cluster_code: string
  end_client_name: string
  project_scope: string
  est_total_deal_value: number
  cluster_status: 'Active_Bidding' | 'Deal_Won' | 'Deal_Lost'
  winning_si_name?: string | null
  created_at: string
  bids?: SiRfpBid[]
}

export interface OrderMilestoneStage {
  key: string
  title: string
  completed: boolean
  date?: string | null
}

export interface OrderWithMilestones {
  id: number
  order_number: string
  customer_name: string
  status: string
  subtotal: number
  tax_amount: number
  discount_amount: number
  grand_total: number
  invoice_number?: string | null
  invoice_status?: string | null
  rep_name?: string | null
  created_at: string
  updated_at: string
  milestone_stages: OrderMilestoneStage[]
}

// ==========================================
// EMAIL & CREDENTIALS MANAGEMENT
// ==========================================
export interface EmailSetting {
  id: number
  title: string
  smtp_host: string
  smtp_port: number
  smtp_username: string
  smtp_password?: string
  smtp_encryption: 'none' | 'ssl' | 'tls'
  from_name: string
  from_email: string
  reply_to?: string | null
  is_active: number | boolean
  created_at?: string
  updated_at?: string
}

export interface EmailTemplate {
  id: number
  template_key: string
  template_name: string
  subject: string
  body_html: string
  body_text?: string | null
  available_variables?: string | null
  category: string
  is_active: number | boolean
  created_at?: string
  updated_at?: string
}

// ==========================================
// SUPERADMIN MASTERS
// ==========================================
export interface CountryMaster {
  id: number
  name: string
  code: string
  phone_code?: string | null
  currency?: string | null
  is_active: number | boolean
  created_at?: string
  updated_at?: string
}

export interface StateMaster {
  id: number
  country_id: number
  zone_id?: number | null
  zone_name?: string | null
  zone_code?: string | null
  postal_circle?: string | null
  name: string
  code?: string | null
  country_name?: string
  is_active: number | boolean
  created_at?: string
  updated_at?: string
}

export interface CityMaster {
  id: number
  state_id: number
  country_id?: number
  zone_id?: number | null
  zone_name?: string | null
  name: string
  pincode?: string | null
  tier?: string | null
  postal_region?: string | null
  latitude?: number | string | null
  longitude?: number | string | null
  is_district?: number | boolean
  state_name?: string
  country_name?: string
  is_active: number | boolean
  created_at?: string
  updated_at?: string
}

export interface ZoneMaster {
  id: number
  code: string
  name: string
  regional_hub?: string | null
  description?: string | null
  state_count?: number
  pincode_count?: number
  is_active: number | boolean
  created_at?: string
  updated_at?: string
}

export interface CourierMaster {
  id: number
  name: string
  code?: string
  tracking_url_template?: string | null
  contact_person?: string | null
  contact_phone?: string | null
  contact_number?: string | null
  contact_email?: string | null
  is_active: number | boolean
  created_at?: string
  updated_at?: string
}

export interface PostalDivisionMaster {
  id: number
  country_id: number
  state_id?: number | null
  zone_id?: number | null
  circle_name: string
  region_name?: string | null
  division_name: string
  name: string
  state_name?: string | null
  zone_name?: string | null
  zone_code?: string | null
  pincode_count?: number
  is_aps_defense: number | boolean
  is_active: number | boolean
  created_at?: string
  updated_at?: string
}

export interface PincodeMaster {
  id: number
  pincode: string
  name: string
  country_id: number
  state_id?: number | null
  city_id?: number | null
  zone_id?: number | null
  division_id?: number | null
  circle_name: string
  region_name?: string | null
  division_name?: string | null
  district_name?: string | null
  state_name?: string | null
  state_name_display?: string | null
  city_name_display?: string | null
  zone_name?: string | null
  primary_office?: string | null
  primary_office_type?: string | null
  delivery_available: number | boolean
  office_count: number
  latitude?: number | string | null
  longitude?: number | string | null
  is_geo_verified: number | boolean
  is_aps_defense: number | boolean
  is_active: number | boolean
  created_at?: string
  updated_at?: string
}

export interface PostOfficeMaster {
  id: number
  pincode_id?: number | null
  pincode: string
  office_name: string
  name: string
  office_type: 'HO' | 'PO' | 'BO' | string
  delivery_status: 'Delivery' | 'Non Delivery' | string
  division_id?: number | null
  division_name: string
  region_name?: string | null
  circle_name: string
  district_name?: string | null
  state_name?: string | null
  state_name_display?: string | null
  city_name_display?: string | null
  zone_name?: string | null
  state_id?: number | null
  city_id?: number | null
  zone_id?: number | null
  latitude?: number | string | null
  longitude?: number | string | null
  raw_latitude?: string | null
  raw_longitude?: string | null
  is_geo_verified: number | boolean
  is_aps_defense: number | boolean
  is_active: number | boolean
  created_at?: string
  updated_at?: string
}

export interface PaginatedMasterResponse<T> {
  items: T[]
  total: number
  page: number
  limit: number
  total_pages: number
  circles?: string[]
  stats?: {
    total: number
    active: number
    inactive: number
    delivery_available: number
    geo_verified: number
  }
}

export interface PincodeLookupResult {
  pincode_master: (PincodeMaster & {
    country_name?: string
    country_code?: string
    state_code?: string
    resolved_state_name?: string
    resolved_city_name?: string
    zone_code?: string
  }) | null
  post_offices: PostOfficeMaster[]
}

// =========================================================================
// Module 11: Inventory, Warehouse, Dispatch, Logistics & Freight (M5 + FR)
// =========================================================================

export type StockBinType = 'GOOD_STOCK' | 'NEED_TO_REPAIR' | 'SCRAP_STOCK' | 'STANDBY_BUFFER'
export type EquipmentFatCategory = 'IN_HOUSE' | 'BATTERY' | 'THIRD_PARTY' | 'SPARES'

export interface InventoryOverview {
  warehouses_count: number
  bin_totals: Record<StockBinType, number>
  pending_stock_requests: number
  open_engineer_spares: number
  fat_pending_blocks: number
  fat_cleared_count: number
  manual_scan_alerts: number
  in_transit_dispatches: number
  delayed_sla_alerts: number
  freight_exception_count: number
  freight_overbilled_inr: number
  claims_shortfall_inr: number
  pending_expenses_count: number
}

export interface WarehouseHub {
  id: number
  code: string
  name: string
  hub_type: string
  zone_id?: number | null
  state_id?: number | null
  city_id?: number | null
  pincode?: string | null
  address?: string | null
  zone_name?: string | null
  state_name?: string | null
  city_name?: string | null
  manager_name?: string | null
  status: string
}

export interface InventoryBinStock {
  id: number
  warehouse_id: number
  warehouse_code?: string
  warehouse_name?: string
  product_id: number
  sku: string
  product_name: string
  category?: string
  unit?: string
  selling_price?: number
  bin_type: StockBinType
  quantity: number
  reserved_quantity: number
  reorder_level: number
  weight_kg: number
  remarks?: string | null
  updated_at?: string
}

export interface InventoryStockRequest {
  id: number
  request_number: string
  warehouse_id: number
  warehouse_name?: string
  product_id: number
  sku?: string
  product_name?: string
  from_bin: StockBinType
  to_bin?: StockBinType | null
  request_type: string
  quantity_delta: number
  reason: string
  status: 'Pending' | 'Approved' | 'Rejected'
  requested_by_name: string
  approved_by_name?: string | null
  created_at: string
}

export interface EngineerSparesCustody {
  id: number
  custody_number: string
  warehouse_id: number
  warehouse_name?: string
  product_id: number
  sku?: string
  product_name?: string
  engineer_id: number
  engineer_name: string
  ticket_ref?: string | null
  issued_qty: number
  consumed_qty: number
  returned_good_qty: number
  returned_repair_qty: number
  balance_qty: number
  status: 'Issued' | 'Partially_Settled' | 'Closed'
  notes?: string | null
  issued_at: string
}

export interface WarehouseFatInspection {
  id: number
  fat_number: string
  dispatch_id?: number | null
  dispatch_number?: string | null
  invoice_number?: string | null
  customer_name?: string | null
  warehouse_id: number
  warehouse_name?: string
  product_id?: number | null
  sku?: string | null
  product_name?: string | null
  equipment_category: EquipmentFatCategory
  serial_number?: string | null
  sampling_policy: string
  sample_selected: number
  thd_pct?: number | null
  load_voltage?: string | null
  discharge_test_notes?: string | null
  certificate_ref?: string | null
  status: 'Pending' | 'Cleared' | 'Failed_Repair_Bin' | 'Exempt_Sample'
  inspected_by_name?: string | null
  inspected_at?: string | null
}

export interface TrackingMilestone {
  ts: string
  status: string
  location: string
  note?: string
}

export interface WarehouseDispatch {
  id: number
  dispatch_number: string
  order_id?: number | null
  order_number?: string | null
  invoice_number?: string | null
  tally_voucher_ref?: string | null
  source_system: string
  warehouse_id: number
  warehouse_code?: string
  warehouse_name?: string
  customer_id?: number | null
  customer_name: string
  destination_city?: string | null
  destination_state?: string | null
  destination_zone_id?: number | null
  destination_zone_name?: string | null
  equipment_category: EquipmentFatCategory
  credit_hold_days: number
  so_created_date?: string | null
  net_so_aging_days: number
  fat_status: 'Pending' | 'Cleared' | 'Failed' | 'Sample_Exempt'
  fat_certificate_ref?: string | null
  serial_number?: string | null
  scan_mode: 'SCAN' | 'MOBILE' | 'MANUAL'
  manual_entry_flag: number
  dc_number?: string | null
  courier_id?: number | null
  courier_name?: string | null
  docket_lr_number?: string | null
  vehicle_number?: string | null
  staging_dock?: string | null
  etd_date?: string | null
  eta_date?: string | null
  pod_file_ref?: string | null
  pod_uploaded_at?: string | null
  tracking_events_json?: string | null
  status: string
  dispatched_at?: string | null
  delivered_at?: string | null
}

export interface FreightRateCard {
  id: number
  courier_id?: number | null
  courier_name: string
  origin_warehouse_id: number
  origin_name: string
  destination_zone_id?: number | null
  destination_zone_name: string
  base_weight_kg: number
  base_rate_inr: number
  per_kg_rate_inr: number
  volumetric_divisor: number
  sla_days: number
  status: string
}

export interface LinkedFreightInvoice {
  invoice_number: string
  contract_ref?: string
  invoice_value: number
  allocated_freight: number
}

export interface FreightLedgerEntry {
  id: number
  lr_number: string
  dispatch_id?: number | null
  courier_id?: number | null
  courier_name: string
  transport_mode: string
  origin_warehouse_id?: number | null
  origin_warehouse_name?: string | null
  destination_zone_id?: number | null
  destination_zone_name?: string | null
  chargeable_weight_kg: number
  expected_cost_inr: number
  billed_amount_inr: number
  variance_inr: number
  allocation_method: 'EQUAL' | 'VALUE'
  linked_invoices: LinkedFreightInvoice[]
  recon_status: string
  debit_note_ref?: string | null
  days_open: number
  notes?: string | null
}

export interface TransitLossClaim {
  id: number
  claim_number: string
  lr_number: string
  dispatch_id?: number | null
  invoice_number?: string | null
  courier_id?: number | null
  transporter_name: string
  damaged_equipment: string
  claim_value_inr: number
  recovered_amount_inr: number
  shortfall_inr: number
  claim_date: string
  recovery_days: number
  surveyor_notes?: string | null
  status: 'Filed' | 'Surveyor_Review' | 'Under_Settlement' | '100_Recovered' | 'Written_Off'
  cfo_approved_by_name?: string | null
  cfo_justification?: string | null
  cfo_signed_hash?: string | null
  cfo_signed_at?: string | null
}

export interface CarrierScorecard {
  transporter_name: string
  shipments_count: number
  claim_count: number
  damage_rate_pct: number
  total_claimed_inr: number
  total_recovered_inr: number
  recovery_pct: number
  avg_recovery_days: number
  penalty_flagged: boolean
}

export interface WarehouseExpense {
  id: number
  expense_number: string
  warehouse_id: number
  warehouse_name?: string
  expense_type: string
  linked_ref?: string | null
  description: string
  amount_inr: number
  status: 'Submitted' | 'Approved' | 'Rejected'
  submitted_by_name: string
  created_at: string
}

export interface InventoryStockMovement {
  id: number
  movement_number: string
  product_id: number
  product_sku: string
  product_name: string
  warehouse_id?: number | null
  warehouse_name?: string | null
  movement_type: string
  direction: 'IN' | 'OUT' | 'TRANSFER'
  moved_qty: number
  quantity_delta: number
  stock_before: number
  stock_after: number
  bin_before?: number | null
  bin_after?: number | null
  source_location: string
  destination_location: string
  source_bin?: string | null
  destination_bin?: string | null
  reference_type?: string | null
  reference_id?: string | null
  reason: string
  unit_cost_snapshot: number
  total_value_impact: number
  performed_by_id?: number | null
  performed_by_name: string
  performed_by_role: string
  ip_address?: string
  created_at: string
}

export interface InventoryAuditLedgerResponse {
  data: InventoryStockMovement[]
  summary: {
    total_movements: number
    total_in_qty: number
    total_in_value: number
    total_out_qty: number
    total_out_value: number
    transfer_count: number
    reconciliation_mismatches: number
  }
  pagination: {
    total: number
    page: number
    limit: number
    total_pages: number
  }
}

export interface InventoryReconciliationRow {
  product_id: number
  sku: string
  product_name: string
  category: string
  unit: string
  cost_price: number
  catalog_stock: number
  bin_good_stock: number
  bin_repair_stock: number
  bin_buffer_stock: number
  bin_scrap_stock: number
  variance: number
  is_reconciled: boolean
  movement_count: number
  last_movement_at?: string | null
}

export interface ProductCategory {
  id: number
  name: string
  code?: string | null
  description?: string | null
  status: 'active' | 'inactive'
  product_count?: number
  created_at?: string
  updated_at?: string
}

export interface ProductAuditTimeline {
  product: Product
  reconciliation: {
    catalog_stock: number
    bin_good_stock_total: number
    variance: number
    is_reconciled: boolean
  }
  bins: InventoryBinStock[]
  movements: InventoryStockMovement[]
}

// ==========================================
// SUPERADMIN SITE & SYSTEM SETTINGS
// ==========================================
export interface SiteSettings {
  id: number
  site_title: string
  site_tagline: string
  app_version: string
  company_name: string
  company_email?: string | null
  company_phone?: string | null
  company_address?: string | null
  tax_id_label: string
  tax_id_value?: string | null
  currency_code: string
  currency_symbol: string
  currency_locale: string
  date_format: string
  timezone: string
  fiscal_year_start_month: number
  default_tax_rate: number
  high_value_order_threshold: number
  support_email?: string | null
  footer_text?: string | null
  updated_by_id?: number | null
  updated_by_name?: string | null
  updated_at?: string
}
