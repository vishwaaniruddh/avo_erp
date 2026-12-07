import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Download,
  History,
  Layers,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
} from 'lucide-react'
import { inventoryApi, productApi } from '@/api/services'
import { trackDownload } from '@/lib/telemetry'
import { useAuthStore } from '@/store/authStore'
import { useSiteSettingsStore } from '@/store/siteSettingsStore'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PaginationControls } from '@/components/ui/pagination'
import { useClientPagination } from '@/hooks/useClientPagination'
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatDate } from '@/lib/utils'
import type { InventoryReconciliationRow, InventoryStockMovement } from '@/types'

import { Select } from '@/components/ui/searchable-select'
const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  MANUAL_ADJUSTMENT: 'Manual Catalog Adjust',
  GRN_INWARD: 'GRN / Purchase Receipt',
  DISPATCH_OUTWARD: 'Physical Dispatch Out',
  DAMAGE_WRITE_OFF: 'Damage / Shrinkage',
  PHYSICAL_AUDIT_COUNT: 'Cycle Count Audit',
  SALES_RETURN: 'Customer / RMA Return',
  OPENING_STOCK: 'Opening / Initial Stock',
  CATALOG_DIRECT_EDIT: 'Catalog Direct Edit',
  BIN_GRN_INWARD: 'Warehouse Bin Inward',
  BIN_MANUAL_DEDUCTION: 'Warehouse Bin Deduction',
  BIN_TRANSFER: 'Internal Bin Transfer',
  STOCK_DISCREPANCY_APPROVED: 'Stock Request Approved',
  SALES_ORDER_ALLOCATION: 'Sales Order Allocation',
  DISPATCH_LR_HANDOFF: 'Courier LR Handoff',
  ENGINEER_SPARES_ISSUE: 'Engineer Spares Issue',
  ENGINEER_SPARES_RETURN_GOOD: 'Engineer Return (Good)',
  ENGINEER_SPARES_RETURN_REPAIR: 'Engineer Return (Repair)',
  ENGINEER_SPARES_CONSUMED: 'Engineer Field Consumed',
  FAT_FAILURE_QUARANTINE: 'FAT Fail Quarantine',
  STOCK_RECONCILIATION: 'Audit Reconciliation',
}

export function InventoryAuditPage() {
  const queryClient = useQueryClient()
  const { user } = useAuthStore()
  const siteSettings = useSiteSettingsStore((s) => s.settings)
  const sym = siteSettings.currency_symbol || '₹'
  const loc = siteSettings.currency_locale || 'en-IN'

  const canReconcile =
    user?.role === 'admin' ||
    ['Admin', 'Executive'].includes(user?.role_type || '') ||
    ['L2', 'L3'].includes(user?.level || '')

  const [activeTab, setActiveTab] = useState<'ledger' | 'reconciliation'>('ledger')
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const [search, setSearch] = useState('')
  const [direction, setDirection] = useState('ALL')
  const [movementType, setMovementType] = useState('ALL')
  const [warehouseId, setWarehouseId] = useState('ALL')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const [selectedMovement, setSelectedMovement] = useState<InventoryStockMovement | null>(null)
  const [reconcileRow, setReconcileRow] = useState<InventoryReconciliationRow | null>(null)
  const [reconcileMode, setReconcileMode] = useState<'SYNC_CATALOG_FROM_BINS' | 'ADJUST_BIN_TO_CATALOG'>(
    'SYNC_CATALOG_FROM_BINS'
  )
  const [reconcileWarehouseId, setReconcileWarehouseId] = useState('')
  const [reconcileReason, setReconcileReason] = useState('')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const { data: warehouses = [] } = useQuery({
    queryKey: ['inventory-warehouses'],
    queryFn: inventoryApi.getWarehouses,
  })

  const { data: ledgerResp, isLoading: loadingLedger, refetch: refetchLedger } = useQuery({
    queryKey: ['inventory-audit-ledger', page, limit, search, direction, movementType, warehouseId, dateFrom, dateTo],
    queryFn: () =>
      inventoryApi.getAuditLedger({
        page,
        limit,
        search: search || undefined,
        direction: direction !== 'ALL' ? direction : undefined,
        movement_type: movementType !== 'ALL' ? movementType : undefined,
        warehouse_id: warehouseId !== 'ALL' ? warehouseId : undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      }),
  })

  const { data: reconciliationRows = [], isLoading: loadingRecon, refetch: refetchRecon } = useQuery({
    queryKey: ['inventory-audit-reconciliation'],
    queryFn: inventoryApi.getAuditReconciliation,
  })

  const reconPagination = useClientPagination(reconciliationRows, 20)

  const { data: productTimeline } = useQuery({
    queryKey: ['product-audit-timeline-preview', selectedMovement?.product_id],
    queryFn: () => productApi.getAuditTimeline(selectedMovement!.product_id),
    enabled: !!selectedMovement?.product_id,
  })

  const reconcileMutation = useMutation({
    mutationFn: inventoryApi.reconcileAuditVariance,
    onSuccess: (mv) => {
      queryClient.invalidateQueries({ queryKey: ['inventory-audit-ledger'] })
      queryClient.invalidateQueries({ queryKey: ['inventory-audit-reconciliation'] })
      queryClient.invalidateQueries({ queryKey: ['products'] })
      queryClient.invalidateQueries({ queryKey: ['inventory-bins'] })
      setReconcileRow(null)
      setReconcileReason('')
      setFeedback({
        type: 'success',
        message: `Reconciled ${mv.product_sku} (${mv.movement_number}): variance cleared cleanly.`,
      })
      setTimeout(() => setFeedback(null), 5000)
    },
    onError: (err: any) => {
      setFeedback({
        type: 'error',
        message: err?.response?.data?.message || err?.message || 'Failed to reconcile variance.',
      })
    },
  })

  const summary = ledgerResp?.summary
  const movements = ledgerResp?.data || []
  const pagination = ledgerResp?.pagination
  const mismatchedRows = reconciliationRows.filter((r) => !r.is_reconciled)

  const handleExportCsv = () => {
    if (movements.length === 0) return
    const headers = [
      'Movement #',
      'Date Time',
      'SKU',
      'Product Name',
      'Movement Type',
      'Direction',
      'Qty Moved',
      'Signed Delta',
      'Stock Before',
      'Stock After',
      'From (Source)',
      'To (Destination)',
      'Warehouse',
      'Reference #',
      'Reason',
      'Value Impact',
      'Performed By',
      'Role',
    ]
    const escape = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`
    const csvRows = [
      headers.map(escape).join(','),
      ...movements.map((m) =>
        [
          m.movement_number,
          m.created_at,
          m.product_sku,
          m.product_name,
          m.movement_type,
          m.direction,
          m.moved_qty,
          m.quantity_delta,
          m.stock_before,
          m.stock_after,
          m.source_location,
          m.destination_location,
          m.warehouse_name || 'Global Catalog',
          m.reference_id || '',
          m.reason,
          m.total_value_impact,
          m.performed_by_name,
          m.performed_by_role,
        ]
          .map(escape)
          .join(',')
      ),
    ]
    const filename = `inventory-audit-ledger-${new Date().toISOString().slice(0, 10)}.csv`
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
    trackDownload({
      source_screen: '/inventory/audit',
      download_type: 'CSV_EXPORT',
      reference_code: 'INVENTORY_AUDIT',
      filename,
      file_format: 'CSV',
      row_or_byte_count: movements.length,
    })
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-white border border-zinc-200 rounded-lg p-4 shadow-2xs">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-md bg-zinc-900 text-white flex items-center justify-center shrink-0">
            <History className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-zinc-900">
              Inventory Stock Audit &amp; Reconciliation Engine
            </h1>
            <p className="text-[11px] text-zinc-500">
              Immutable SKU movement ledger tracking where every unit came from, where it went, exact reason, actor, and catalog vs bin variance.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/inventory/catalog">
            <Button size="sm" variant="outline" className="h-8 text-xs border-zinc-200">
              Product Catalog
            </Button>
          </Link>
          <Link to="/inventory/bins">
            <Button size="sm" variant="outline" className="h-8 text-xs border-zinc-200">
              <Layers className="w-3.5 h-3.5 mr-1.5" />
              Bins &amp; FAT
            </Button>
          </Link>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              refetchLedger()
              refetchRecon()
            }}
            className="h-8 text-xs border-zinc-200"
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={handleExportCsv}
            disabled={movements.length === 0}
            className="h-8 text-xs bg-zinc-900 text-white hover:bg-zinc-800"
          >
            <Download className="w-3.5 h-3.5 mr-1.5" />
            Export CSV
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-lg text-xs flex items-center gap-2 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          {feedback.message}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-medium text-zinc-500">Logged Movements</div>
            <div className="text-xl font-bold text-zinc-900 mt-0.5 font-mono">
              {(summary?.total_movements ?? 0).toLocaleString(loc)}
            </div>
            <div className="text-[10px] text-zinc-400 mt-0.5">Immutable audit records</div>
          </CardContent>
        </Card>

        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-medium text-emerald-700 flex items-center gap-1">
              <ArrowDownLeft className="w-3.5 h-3.5" /> Stock Inward (+)
            </div>
            <div className="text-xl font-bold text-emerald-800 mt-0.5 font-mono">
              +{(summary?.total_in_qty ?? 0).toLocaleString(loc)}
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5 font-mono">
              {sym}
              {(summary?.total_in_value ?? 0).toLocaleString(loc)} cost value
            </div>
          </CardContent>
        </Card>

        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-medium text-rose-700 flex items-center gap-1">
              <ArrowUpRight className="w-3.5 h-3.5" /> Stock Outward (-)
            </div>
            <div className="text-xl font-bold text-rose-800 mt-0.5 font-mono">
              -{(summary?.total_out_qty ?? 0).toLocaleString(loc)}
            </div>
            <div className="text-[10px] text-zinc-500 mt-0.5 font-mono">
              {sym}
              {(summary?.total_out_value ?? 0).toLocaleString(loc)} cost value
            </div>
          </CardContent>
        </Card>

        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3.5">
            <div className="text-[11px] font-medium text-blue-700 flex items-center gap-1">
              <ArrowLeftRight className="w-3.5 h-3.5" /> Transfers &amp; Handover
            </div>
            <div className="text-xl font-bold text-blue-800 mt-0.5 font-mono">
              {(summary?.transfer_count ?? 0).toLocaleString(loc)}
            </div>
            <div className="text-[10px] text-zinc-400 mt-0.5">Bins, FAT &amp; LR dispatch</div>
          </CardContent>
        </Card>

        <button
          type="button"
          onClick={() => setActiveTab('reconciliation')}
          className={`text-left rounded-lg border p-3.5 transition-colors cursor-pointer ${
            mismatchedRows.length > 0
              ? 'bg-amber-50/70 border-amber-300 hover:bg-amber-50'
              : 'bg-white border-zinc-200 hover:bg-zinc-50'
          }`}
        >
          <div className="text-[11px] font-medium text-zinc-600 flex items-center gap-1">
            <Scale className="w-3.5 h-3.5" /> Catalog vs Bin Variance
          </div>
          <div
            className={`text-xl font-bold mt-0.5 font-mono ${
              mismatchedRows.length > 0 ? 'text-amber-800' : 'text-emerald-700'
            }`}
          >
            {mismatchedRows.length} SKU{mismatchedRows.length === 1 ? '' : 's'}
          </div>
          <div className="text-[10px] text-zinc-500 mt-0.5">
            {mismatchedRows.length > 0 ? 'Click to review & reconcile' : '100% bin-catalog synced'}
          </div>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 bg-white border border-zinc-200 rounded-lg p-1 w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('ledger')}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'ledger' ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'
          }`}
        >
          Stock Movement Audit Ledger ({pagination?.total ?? movements.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('reconciliation')}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'reconciliation' ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'
          }`}
        >
          <span>Catalog vs Warehouse Bin Reconciliation</span>
          {mismatchedRows.length > 0 && (
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                activeTab === 'reconciliation' ? 'bg-amber-400 text-zinc-950' : 'bg-amber-100 text-amber-800'
              }`}
            >
              {mismatchedRows.length}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: IMMUTABLE STOCK MOVEMENT AUDIT LEDGER */}
      {activeTab === 'ledger' && (
        <div className="space-y-3">
          <Card className="border-zinc-200 shadow-2xs">
            <CardContent className="p-3 grid grid-cols-1 md:grid-cols-6 gap-2 items-center">
              <div className="relative md:col-span-2">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-zinc-400" />
                <Input
                  type="search"
                  placeholder="Search SKU, product, MV#, ref#, reason, or user..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    setPage(1)
                  }}
                  className="h-8 pl-8 text-xs bg-zinc-50/70"
                />
              </div>
              <Select
                aria-label="Filter by direction"
                value={direction}
                onChange={(e) => {
                  setDirection(e.target.value)
                  setPage(1)
                }}
                className="h-8 px-2 text-xs rounded-md border border-zinc-200 bg-zinc-50"
              >
                <option value="ALL">All Directions</option>
                <option value="IN">IN (+) Receipts &amp; Returns</option>
                <option value="OUT">OUT (-) Issues &amp; Deductions</option>
                <option value="TRANSFER">TRANSFER / Dispatch Handover</option>
              </Select>
              <Select
                aria-label="Filter by movement type"
                value={movementType}
                onChange={(e) => {
                  setMovementType(e.target.value)
                  setPage(1)
                }}
                className="h-8 px-2 text-xs rounded-md border border-zinc-200 bg-zinc-50"
              >
                <option value="ALL">All Movement Types</option>
                {Object.entries(MOVEMENT_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filter by warehouse"
                value={warehouseId}
                onChange={(e) => {
                  setWarehouseId(e.target.value)
                  setPage(1)
                }}
                className="h-8 px-2 text-xs rounded-md border border-zinc-200 bg-zinc-50"
              >
                <option value="ALL">All Warehouses + Catalog</option>
                <option value="CATALOG_ONLY">Catalog Pool Only (No Hub)</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
              <div className="flex items-center gap-1">
                <Input
                  type="date"
                  aria-label="Date from"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value)
                    setPage(1)
                  }}
                  className="h-8 text-[11px] px-1.5"
                />
                <Input
                  type="date"
                  aria-label="Date to"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value)
                    setPage(1)
                  }}
                  className="h-8 text-[11px] px-1.5"
                />
              </div>
            </CardContent>
          </Card>

          <Card className="border-zinc-200 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <Table className="min-w-[1050px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 text-center text-[11px]">#</TableHead>
                    <TableHead className="text-[11px]">Date &amp; Movement #</TableHead>
                    <TableHead className="text-[11px]">Product / SKU</TableHead>
                    <TableHead className="text-[11px]">Direction &amp; Qty</TableHead>
                    <TableHead className="text-[11px] text-center">Stock Before → After</TableHead>
                    <TableHead className="text-[11px]">From Where → Where Gone</TableHead>
                    <TableHead className="text-[11px]">Reason &amp; Reference</TableHead>
                    <TableHead className="text-[11px]">Performed By</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingLedger ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-10 text-xs text-zinc-500">
                        Loading immutable inventory movement ledger...
                      </TableCell>
                    </TableRow>
                  ) : movements.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-10 text-xs text-zinc-500">
                        No inventory stock movements match your filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    movements.map((m, idx) => {
                      const rowNum = ((pagination?.page ?? 1) - 1) * (pagination?.limit ?? limit) + idx + 1
                      const isIn = m.direction === 'IN'
                      const isOut = m.direction === 'OUT'
                      return (
                        <TableRow
                          key={m.id}
                          onClick={() => setSelectedMovement(m)}
                          className="hover:bg-zinc-50/80 cursor-pointer transition-colors"
                        >
                          <TableCell className="text-center font-mono text-[11px] text-zinc-400 w-10">
                            {rowNum}
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            <div className="font-mono font-semibold text-zinc-900">{m.movement_number}</div>
                            <div className="text-[10px] text-zinc-500">{formatDate(m.created_at)}</div>
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="font-medium text-zinc-900">{m.product_name}</div>
                            <div className="text-[10px] font-mono text-zinc-500">{m.product_sku}</div>
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[11px] font-bold ${
                                isIn
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : isOut
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-blue-50 text-blue-700 border-blue-200'
                              }`}
                            >
                              {isIn ? `+${m.moved_qty}` : isOut ? `-${m.moved_qty}` : `⇄ ${m.moved_qty}`}
                              <span className="text-[9px] font-semibold uppercase opacity-80">{m.direction}</span>
                            </span>
                            <div className="text-[10px] text-zinc-500 mt-0.5">
                              {MOVEMENT_TYPE_LABELS[m.movement_type] || m.movement_type}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-center font-mono whitespace-nowrap">
                            {m.stock_before === 0 && m.stock_after === 0 && m.bin_before === null ? (
                              <span className="text-[10px] text-zinc-400">Ref Trace</span>
                            ) : (
                              <>
                                <span className="text-zinc-500">{m.stock_before}</span>
                                <ArrowRight className="w-3 h-3 inline mx-1 text-zinc-400" />
                                <strong className="text-zinc-900">{m.stock_after}</strong>
                              </>
                            )}
                            {m.bin_before !== null && m.bin_before !== undefined && (
                              <div className="text-[10px] text-zinc-500">
                                Bin: {m.bin_before} → {m.bin_after}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-xs max-w-[260px]">
                            <div className="text-[11px] text-zinc-500 truncate" title={m.source_location}>
                              From: <span className="text-zinc-800 font-medium">{m.source_location}</span>
                            </div>
                            <div className="text-[11px] text-zinc-500 truncate" title={m.destination_location}>
                              To: <span className="text-zinc-900 font-semibold">{m.destination_location}</span>
                            </div>
                          </TableCell>
                          <TableCell className="text-xs max-w-[240px]">
                            <div className="text-zinc-800 line-clamp-2" title={m.reason}>
                              {m.reason}
                            </div>
                            {m.reference_id && (
                              <div className="text-[10px] font-mono text-zinc-500 mt-0.5">
                                Ref: {m.reference_id}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            <div className="font-medium text-zinc-900">{m.performed_by_name}</div>
                            <div className="text-[10px] text-zinc-500 uppercase">{m.performed_by_role}</div>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </div>
            {pagination && (
              <div className="border-t border-zinc-200 p-2 bg-zinc-50/40">
                <PaginationControls
                  currentPage={pagination.page}
                  totalPages={pagination.total_pages}
                  totalItems={pagination.total}
                  limit={pagination.limit}
                  onPageChange={setPage}
                  onLimitChange={(l) => {
                    setLimit(l)
                    setPage(1)
                  }}
                />
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 2: CATALOG VS WAREHOUSE BIN RECONCILIATION */}
      {activeTab === 'reconciliation' && (
        <Card className="border-zinc-200 shadow-2xs overflow-hidden">
          <div className="p-3 border-b border-zinc-100 flex items-center justify-between bg-zinc-50/60">
            <div>
              <h2 className="text-xs font-semibold text-zinc-900">
                SKU-Level Reconciliation: Product Catalog Stock vs Sum of Warehouse GOOD_STOCK Bins
              </h2>
              <p className="text-[11px] text-zinc-500">
                Detects variance caused by un-warehoused catalog adjustments or sales allocations vs physical storage bins.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 text-center text-[11px]">#</TableHead>
                  <TableHead className="text-[11px]">Product / SKU</TableHead>
                  <TableHead className="text-[11px] text-right">Catalog Stock</TableHead>
                  <TableHead className="text-[11px] text-right">Bins GOOD_STOCK</TableHead>
                  <TableHead className="text-[11px] text-right">Variance</TableHead>
                  <TableHead className="text-[11px] text-right">Repair / Buffer / Scrap</TableHead>
                  <TableHead className="text-[11px] text-center">Audit Events</TableHead>
                  <TableHead className="text-[11px] text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loadingRecon ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center py-8 text-xs text-zinc-500">
                      Computing catalog vs bin reconciliation...
                    </TableCell>
                  </TableRow>
                ) : (
                  reconPagination.paginatedItems.map((r, idx) => (
                    <TableRow key={r.product_id} className={!r.is_reconciled ? 'bg-amber-50/40' : ''}>
                      <TableCell className="text-center font-mono text-[11px] text-zinc-400 w-10">
                        {reconPagination.offset + idx + 1}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium text-zinc-900">{r.product_name}</div>
                        <div className="text-[10px] font-mono text-zinc-500">{r.sku}</div>
                      </TableCell>
                      <TableCell className="text-xs font-mono font-bold text-right">
                        {r.catalog_stock} {r.unit}
                      </TableCell>
                      <TableCell className="text-xs font-mono font-bold text-right">
                        {r.bin_good_stock} {r.unit}
                      </TableCell>
                      <TableCell className="text-xs font-mono text-right">
                        {r.is_reconciled ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                            <CheckCircle2 className="w-3 h-3" /> Matched (0)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                            <AlertTriangle className="w-3 h-3" /> {r.variance > 0 ? `+${r.variance}` : r.variance}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-[11px] font-mono text-right text-zinc-600">
                        R:{r.bin_repair_stock} · B:{r.bin_buffer_stock} · S:{r.bin_scrap_stock}
                      </TableCell>
                      <TableCell className="text-xs text-center">
                        <button
                          type="button"
                          onClick={() => {
                            setSearch(r.sku)
                            setPage(1)
                            setActiveTab('ledger')
                          }}
                          className="text-xs font-mono text-blue-600 hover:underline cursor-pointer"
                        >
                          {r.movement_count} log{r.movement_count === 1 ? '' : 's'}
                        </button>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {!r.is_reconciled && canReconcile ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setReconcileRow(r)
                              setReconcileMode('ADJUST_BIN_TO_CATALOG')
                              setReconcileWarehouseId(warehouses[0]?.id ? String(warehouses[0].id) : '')
                              setReconcileReason('')
                            }}
                            className="h-7 px-2 text-[11px] border-amber-300 text-amber-900 hover:bg-amber-100"
                          >
                            <ShieldCheck className="w-3 h-3 mr-1" /> Reconcile
                          </Button>
                        ) : (
                          <span className="text-[11px] text-zinc-400">
                            {r.is_reconciled ? 'Balanced' : 'L2/Admin Only'}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          {reconPagination.totalItems > 0 && (
            <PaginationControls
              currentPage={reconPagination.currentPage}
              totalPages={reconPagination.totalPages}
              totalItems={reconPagination.totalItems}
              limit={reconPagination.limit}
              onPageChange={reconPagination.setPage}
              onLimitChange={reconPagination.setLimit}
            />
          )}
        </Card>
      )}

      {/* Modal: Movement & Full SKU Audit Inspection */}
      <Dialog open={!!selectedMovement} onClose={() => setSelectedMovement(null)} maxWidth="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            Audit Trace: {selectedMovement?.movement_number} ({selectedMovement?.product_sku})
          </DialogTitle>
          <DialogDescription>
            Full origin, destination, justification, and live bin-vs-catalog balance for {selectedMovement?.product_name}
          </DialogDescription>
        </DialogHeader>
        {selectedMovement && (
          <div className="space-y-4 py-3 text-xs">
            <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-zinc-50 border border-zinc-200">
              <div>
                <div className="text-[10px] uppercase text-zinc-400 font-semibold">From Where (Source)</div>
                <div className="font-semibold text-zinc-900 mt-0.5">{selectedMovement.source_location}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-zinc-400 font-semibold">Where It Went (Destination)</div>
                <div className="font-semibold text-zinc-900 mt-0.5">{selectedMovement.destination_location}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-zinc-400 font-semibold">Movement Type &amp; Qty</div>
                <div className="font-mono font-bold text-zinc-900 mt-0.5">
                  {MOVEMENT_TYPE_LABELS[selectedMovement.movement_type] || selectedMovement.movement_type} ·{' '}
                  {selectedMovement.direction === 'IN'
                    ? `+${selectedMovement.moved_qty}`
                    : selectedMovement.direction === 'OUT'
                    ? `-${selectedMovement.moved_qty}`
                    : `⇄ ${selectedMovement.moved_qty}`}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-zinc-400 font-semibold">Before → After Stock</div>
                <div className="font-mono font-bold text-zinc-900 mt-0.5">
                  {selectedMovement.stock_before} → {selectedMovement.stock_after}
                  {selectedMovement.bin_before !== null && selectedMovement.bin_before !== undefined && (
                    <span className="text-zinc-500 font-normal ml-2">
                      (Bin: {selectedMovement.bin_before} → {selectedMovement.bin_after})
                    </span>
                  )}
                </div>
              </div>
              <div className="col-span-2">
                <div className="text-[10px] uppercase text-zinc-400 font-semibold">Audit Reason / Justification</div>
                <div className="text-zinc-900 bg-white border border-zinc-200 rounded p-2 mt-1">
                  {selectedMovement.reason}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-zinc-400 font-semibold">Reference / Voucher</div>
                <div className="font-mono text-zinc-800 mt-0.5">
                  {selectedMovement.reference_type || 'Movement'}: {selectedMovement.reference_id || '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-zinc-400 font-semibold">Actor &amp; Timestamp</div>
                <div className="text-zinc-800 mt-0.5">
                  {selectedMovement.performed_by_name} ({selectedMovement.performed_by_role}) ·{' '}
                  {formatDate(selectedMovement.created_at)}
                </div>
              </div>
            </div>

            {productTimeline && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-700">
                  <span>Current Warehouse Bin Distribution for {productTimeline.product.sku}</span>
                  <span className="font-mono">
                    Catalog: {productTimeline.reconciliation.catalog_stock} | Bins GOOD_STOCK:{' '}
                    {productTimeline.reconciliation.bin_good_stock_total}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                  {productTimeline.bins.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between p-2 rounded border border-zinc-200 bg-white text-[11px]"
                    >
                      <div>
                        <div className="font-medium text-zinc-900">{b.warehouse_name}</div>
                        <div className="font-mono text-[10px] text-zinc-500">{b.bin_type}</div>
                      </div>
                      <div className="font-mono font-bold text-zinc-900">{b.quantity}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => setSelectedMovement(null)}>
            Close
          </Button>
        </DialogFooter>
      </Dialog>

      {/* Modal: Reconcile Catalog vs Warehouse Bin Variance */}
      <Dialog open={!!reconcileRow} onClose={() => setReconcileRow(null)} maxWidth="max-w-md">
        <DialogHeader>
          <DialogTitle>Reconcile Variance: {reconcileRow?.sku}</DialogTitle>
          <DialogDescription>
            Catalog Stock: <strong>{reconcileRow?.catalog_stock}</strong> vs Warehouse GOOD_STOCK Sum:{' '}
            <strong>{reconcileRow?.bin_good_stock}</strong> (Variance:{' '}
            <strong>{reconcileRow && reconcileRow.variance > 0 ? `+${reconcileRow.variance}` : reconcileRow?.variance}</strong>)
          </DialogDescription>
        </DialogHeader>
        {reconcileRow && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              reconcileMutation.mutate({
                product_id: reconcileRow.product_id,
                warehouse_id: reconcileMode === 'ADJUST_BIN_TO_CATALOG' ? Number(reconcileWarehouseId) : null,
                mode: reconcileMode,
                reason: reconcileReason,
              })
            }}
            className="space-y-3 py-2 text-xs"
          >
            <div>
              <Label className="text-xs">Reconciliation Strategy *</Label>
              <Select
                value={reconcileMode}
                onChange={(e) => setReconcileMode(e.target.value as any)}
                className="w-full h-8 px-2 text-xs border border-zinc-200 rounded-md mt-1 bg-zinc-50"
              >
                <option value="ADJUST_BIN_TO_CATALOG">
                  Keep Catalog Stock ({reconcileRow.catalog_stock}) &amp; absorb variance into a Warehouse Bin
                </option>
                <option value="SYNC_CATALOG_FROM_BINS">
                  Reset Catalog Stock to match Warehouse GOOD_STOCK sum ({reconcileRow.bin_good_stock})
                </option>
              </Select>
            </div>
            {reconcileMode === 'ADJUST_BIN_TO_CATALOG' && (
              <div>
                <Label className="text-xs">Target Warehouse Hub *</Label>
                <Select
                  value={reconcileWarehouseId}
                  onChange={(e) => setReconcileWarehouseId(e.target.value)}
                  required
                  className="w-full h-8 px-2 text-xs border border-zinc-200 rounded-md mt-1 bg-zinc-50"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.code})
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div>
              <Label className="text-xs">Mandatory Reconciliation Justification *</Label>
              <Input
                value={reconcileReason}
                onChange={(e) => setReconcileReason(e.target.value)}
                placeholder="e.g. Align catalog deduction -10 to Pune Factory Hub"
                required
                className="h-8 text-xs mt-1"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setReconcileRow(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                isLoading={reconcileMutation.isPending}
                className="bg-zinc-900 text-white"
              >
                Post Audited Reconciliation
              </Button>
            </DialogFooter>
          </form>
        )}
      </Dialog>
    </div>
  )
}
