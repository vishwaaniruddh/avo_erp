import type { SupplyType } from '@/types'

export const M4_SUPPLY_TYPE_LIST: {
  key: SupplyType
  label: string
  tagline: string
  poRequired: boolean
  zeroValueOpex: boolean
  requiresCfoEpc: boolean
  badgeClass: string
}[] = [
  {
    key: 'New_Equipment',
    label: 'New Equipment Sale',
    tagline: 'Commercial GST order with mandatory Customer PO & credit screen',
    poRequired: true,
    zeroValueOpex: false,
    requiresCfoEpc: false,
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  {
    key: 'Rental_Opex',
    label: 'Rental / Opex Deploy',
    tagline: 'Depletes physical stock into OPEX asset allocation (₹0.00 revenue)',
    poRequired: true,
    zeroValueOpex: true,
    requiresCfoEpc: false,
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  {
    key: 'Standby_Buffer',
    label: 'Standby / Buffer Loaner',
    tagline: 'Temporary replacement buffer tracked at cost under warranty goodwill',
    poRequired: true,
    zeroValueOpex: true,
    requiresCfoEpc: false,
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  {
    key: 'Branch_Transfer',
    label: 'Branch Transfer',
    tagline: 'Inter-branch movement (PO Gate 1.2 exempt, zero-value transfer)',
    poRequired: false,
    zeroValueOpex: true,
    requiresCfoEpc: false,
    badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
  },
  {
    key: 'Recurring_AMC',
    label: 'Recurring AMC',
    tagline: 'Periodic service contract eligible for SO-02 synthetic SO billing',
    poRequired: true,
    zeroValueOpex: false,
    requiresCfoEpc: false,
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    key: 'Solar_EPC',
    label: 'Solar EPC Work Order',
    tagline: 'Turnkey milestone schedule; held at Gate 1.4 until CFO EPC Sign-off',
    poRequired: true,
    zeroValueOpex: false,
    requiresCfoEpc: true,
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
  },
]

export function getSupplyTypeMeta(supplyType?: string | null) {
  return (
    M4_SUPPLY_TYPE_LIST.find((s) => s.key === supplyType) || M4_SUPPLY_TYPE_LIST[0]
  )
}

export const M4_ACCOUNTING_MATRIX = [
  {
    title: 'Rental / Opex Equipment',
    supplyType: 'Rental_Opex',
    stockEffect: 'Physical stock decremented via OPEX_ZERO_VALUE_ALLOCATION',
    ledgerEffect: 'Capitalized/tracked in so_asset_allocations at cost_price; Commercial Invoice = ₹0.00',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
  },
  {
    title: 'Standby / Buffer Units',
    supplyType: 'Standby_Buffer',
    stockEffect: 'Physical inventory decremented to Customer Site pool',
    ledgerEffect: 'Service Warranty / Goodwill memo at cost; never inflates GST top-line',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  {
    title: 'Inter-Branch Stock Transfer',
    supplyType: 'Branch_Transfer',
    stockEffect: 'Fulfillment stock moved cleanly without commercial buyer exposure',
    ledgerEffect: 'Customer PO waived at Gate 1.2; zero-value Stock Journal XML in Tally',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  {
    title: 'Commercial Sales & Recurring AMC',
    supplyType: 'New_Equipment / Recurring_AMC / Solar_EPC',
    stockEffect: 'Physical stock allocated upon Gate 1.4 Clearance or CFO Override',
    ledgerEffect: 'Full GST Revenue + Customer Exposure + Sales Voucher XML to Tally',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
  },
]

export const M4_HOLD_REASON_LABELS: Record<string, string> = {
  Credit_Exposure: 'Credit Limit Exceeded (SO-10)',
  Overdue_Invoice: 'Overdue Unpaid Invoice (SO-10)',
  CFO_EPC_Signoff: 'Pending CFO EPC Sign-off (SO-09)',
  PO_Revision: 'Customer PO Revision (SO-12)',
  Customer_Request: 'Customer Delivery Hold',
  Site_Not_Ready: 'Site / Civil Readiness Hold',
}
