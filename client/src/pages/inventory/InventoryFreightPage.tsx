import { useId, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Plus,
  Receipt,
  Route,
  Search,
  Wallet,
} from 'lucide-react'
import { inventoryApi, invoiceApi, mastersApi } from '@/api/services'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PaginationControls } from '@/components/ui/pagination'
import { useClientPagination } from '@/hooks/useClientPagination'
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAuthStore } from '@/store/authStore'
import { useSiteSettingsStore } from '@/store/siteSettingsStore'
import type {
  CourierMaster,
  FreightLedgerEntry,
  FreightRateCard,
  Invoice,
  WarehouseDispatch,
  WarehouseExpense,
  WarehouseHub,
  ZoneMaster,
} from '@/types'

import { Select } from '@/components/ui/searchable-select'
export function InventoryFreightPage() {
  const queryClient = useQueryClient()
  const baseId = useId()
  const { canApproveOrders } = useAuthStore()
  const canApprove = canApproveOrders()
  const siteSettings = useSiteSettingsStore((s) => s.settings)
  const sym = siteSettings.currency_symbol || '₹'
  const loc = siteSettings.currency_locale || 'en-IN'

  const [tab, setTab] = useState<'ledger' | 'ratecards' | 'expenses'>('ledger')
  const [reconFilter, setReconFilter] = useState('ALL')
  const [search, setSearch] = useState('')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Freight LR Reconciliation Modal (zero mock pre-fills)
  const [isLrOpen, setIsLrOpen] = useState(false)
  const [lrNumber, setLrNumber] = useState('')
  const [lrCourierId, setLrCourierId] = useState('')
  const [lrOriginWhId, setLrOriginWhId] = useState('')
  const [lrDestZoneId, setLrDestZoneId] = useState('')
  const [lrWeight, setLrWeight] = useState('')
  const [lrBilled, setLrBilled] = useState('')
  const [lrMethod, setLrMethod] = useState<'EQUAL' | 'VALUE'>('VALUE')
  const [lrMode, setLrMode] = useState('Courier_Contract')
  const [inv1No, setInv1No] = useState('')
  const [inv1Val, setInv1Val] = useState('')
  const [inv2No, setInv2No] = useState('')
  const [inv2Val, setInv2Val] = useState('')

  // Rate Card Modal (blank by default)
  const [isRcOpen, setIsRcOpen] = useState(false)
  const [rcCourierId, setRcCourierId] = useState('')
  const [rcOriginId, setRcOriginId] = useState('')
  const [rcDestZoneId, setRcDestZoneId] = useState('')
  const [rcBaseWt, setRcBaseWt] = useState('')
  const [rcBaseRate, setRcBaseRate] = useState('')
  const [rcPerKg, setRcPerKg] = useState('')
  const [rcSla, setRcSla] = useState('')

  // WH-10 Expense Modal
  const [isExpOpen, setIsExpOpen] = useState(false)
  const [expWhId, setExpWhId] = useState('')
  const [expType, setExpType] = useState('Delivery_Expense')
  const [expRef, setExpRef] = useState('')
  const [expDesc, setExpDesc] = useState('')
  const [expAmt, setExpAmt] = useState('')

  const { data: overview } = useQuery({ queryKey: ['inventory-overview'], queryFn: inventoryApi.getOverview })
  const { data: ledger = [], isLoading: loadingLedger } = useQuery<FreightLedgerEntry[]>({
    queryKey: ['inventory-freight', reconFilter, search],
    queryFn: () => inventoryApi.getFreightLedger({ recon_status: reconFilter, search: search || undefined }),
  })
  const { data: rateCards = [] } = useQuery<FreightRateCard[]>({
    queryKey: ['inventory-rate-cards'],
    queryFn: inventoryApi.getRateCards,
  })
  const { data: expenses = [] } = useQuery<WarehouseExpense[]>({
    queryKey: ['inventory-expenses'],
    queryFn: inventoryApi.getExpenses,
  })
  const ledgerPagination = useClientPagination(ledger, 20)
  const rateCardsPagination = useClientPagination(rateCards, 20)
  const expensesPagination = useClientPagination(expenses, 20)
  const { data: warehouses = [] } = useQuery<WarehouseHub[]>({
    queryKey: ['inventory-warehouses'],
    queryFn: inventoryApi.getWarehouses,
  })
  const { data: couriers = [] } = useQuery<CourierMaster[]>({
    queryKey: ['masters-couriers'],
    queryFn: () => mastersApi.getCouriers(),
  })
  const { data: zones = [] } = useQuery<ZoneMaster[]>({
    queryKey: ['masters-zones'],
    queryFn: () => mastersApi.getZones(),
  })
  const { data: dispatches = [] } = useQuery<WarehouseDispatch[]>({
    queryKey: ['inventory-dispatches-all'],
    queryFn: () => inventoryApi.getDispatches(),
  })
  const { data: invoicesRes } = useQuery({
    queryKey: ['invoices-for-freight'],
    queryFn: () => invoiceApi.getAll({ page: 1, limit: 100 }),
  })
  const invoices: Invoice[] = useMemo(() => invoicesRes?.data || [], [invoicesRes])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['inventory-freight'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-rate-cards'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-expenses'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-overview'] })
  }

  const showToast = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message })
    if (type === 'success') setTimeout(() => setFeedback(null), 4000)
  }

  const lrMutation = useMutation({
    mutationFn: inventoryApi.saveFreightEntry,
    onSuccess: (res) => {
      invalidate()
      setIsLrOpen(false)
      showToast('success', `LR ${res.lr_number} saved — status: ${res.recon_status}${res.debit_note_ref ? ` (${res.debit_note_ref})` : ''}.`)
    },
    onError: (e: any) => showToast('error', e?.message || 'Failed to save freight entry.'),
  })

  const rcMutation = useMutation({
    mutationFn: inventoryApi.saveRateCard,
    onSuccess: () => {
      invalidate()
      setIsRcOpen(false)
      showToast('success', 'Contracted lane rate card saved.')
    },
    onError: (e: any) => showToast('error', e?.message || 'Failed to save rate card.'),
  })

  const expMutation = useMutation({
    mutationFn: inventoryApi.createExpense,
    onSuccess: () => {
      invalidate()
      setIsExpOpen(false)
      showToast('success', 'Warehouse/delivery expense claim submitted (WH-10).')
    },
    onError: (e: any) => showToast('error', e?.message || 'Failed to submit expense.'),
  })

  const decideExpMutation = useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: 'APPROVE' | 'REJECT' }) =>
      inventoryApi.decideExpense(id, decision),
    onSuccess: () => {
      invalidate()
      showToast('success', 'Expense claim status updated.')
    },
    onError: (e: any) => showToast('error', e?.message || 'Failed to approve expense.'),
  })

  // Live preview from database freight_rate_cards (returns null when no DB rate card exists)
  const liveExpectedCost = useMemo(() => {
    const wt = parseFloat(lrWeight)
    if (!lrOriginWhId || !wt || wt <= 0) return null
    const match = rateCards.find(
      (rc) =>
        String(rc.origin_warehouse_id) === lrOriginWhId &&
        (!lrDestZoneId || String(rc.destination_zone_id || '') === lrDestZoneId) &&
        (!lrCourierId || String(rc.courier_id || '') === lrCourierId)
    )
    if (!match) return null
    return Math.round(match.base_rate_inr + Math.max(0, wt - match.base_weight_kg) * match.per_kg_rate_inr)
  }, [rateCards, lrOriginWhId, lrDestZoneId, lrCourierId, lrWeight])

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-3.5 px-4 rounded-lg border border-zinc-200 shadow-2xs">
        <div>
          <h1 className="text-sm font-semibold tracking-tight text-zinc-900 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-zinc-800" />
            Freight Ledger, Rate Card Audit &amp; Branch Expenses
            <span className="text-[10px] font-mono bg-zinc-100 text-zinc-700 px-1.5 py-0.5 rounded border border-zinc-200">
              FR-01..09 · WH-10
            </span>
          </h1>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            LR-keyed freight reconciliation, multi-invoice equal vs. pro-rata allocation, ghost bill exceptions &amp; branch expenses.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setExpWhId('')
              setExpType('Delivery_Expense')
              setExpDesc('')
              setExpAmt('')
              setExpRef('')
              setIsExpOpen(true)
            }}
            className="h-8 text-xs border-zinc-300"
          >
            <Wallet className="w-3.5 h-3.5 mr-1.5" />
            Log Expense (WH-10)
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setRcCourierId('')
              setRcOriginId('')
              setRcDestZoneId('')
              setRcBaseWt('')
              setRcBaseRate('')
              setRcPerKg('')
              setRcSla('')
              setIsRcOpen(true)
            }}
            className="h-8 text-xs border-zinc-300"
          >
            <Route className="w-3.5 h-3.5 mr-1.5" />
            Add Rate Card
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setLrNumber('')
              setLrCourierId('')
              setLrOriginWhId('')
              setLrDestZoneId('')
              setLrWeight('')
              setLrBilled('')
              setLrMethod('VALUE')
              setLrMode('Courier_Contract')
              setInv1No('')
              setInv1Val('')
              setInv2No('')
              setInv2Val('')
              setIsLrOpen(true)
            }}
            className="h-8 text-xs bg-zinc-900 hover:bg-black text-white"
          >
            <Plus className="w-3.5 h-3.5 mr-1.5" />
            Reconcile LR Bill
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
          className={`flex items-center justify-between px-3 py-2 rounded-md border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="font-bold px-1 cursor-pointer">×</button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Over-Billed Variance</p>
              <p className="text-lg font-bold text-rose-700 font-mono mt-0.5">
                {sym}{(overview?.freight_overbilled_inr ?? 0).toLocaleString(loc)}
              </p>
              <p className="text-[10px] text-zinc-500">Debit notes flagged (FR-06)</p>
            </div>
            <AlertTriangle className="w-5 h-5 text-rose-600" />
          </CardContent>
        </Card>
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Exception LRs (FR-09)</p>
              <p className="text-lg font-bold text-amber-700 font-mono mt-0.5">{overview?.freight_exception_count ?? 0}</p>
              <p className="text-[10px] text-zinc-500">Ghost bills &amp; &gt;60d accruals</p>
            </div>
            <Receipt className="w-5 h-5 text-amber-600" />
          </CardContent>
        </Card>
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Lane Rate Cards</p>
              <p className="text-lg font-bold text-zinc-900 font-mono mt-0.5">{rateCards.length}</p>
              <p className="text-[10px] text-zinc-500">Zone × Weight slab rules</p>
            </div>
            <Route className="w-5 h-5 text-blue-600" />
          </CardContent>
        </Card>
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Pending WH-10 Claims</p>
              <p className="text-lg font-bold text-blue-700 font-mono mt-0.5">{overview?.pending_expenses_count ?? 0}</p>
              <p className="text-[10px] text-zinc-500">Branch &amp; tempo vouchers</p>
            </div>
            <Wallet className="w-5 h-5 text-blue-600" />
          </CardContent>
        </Card>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-200 pb-2">
        {[
          { id: 'ledger', label: `Freight Cost Ledger (${ledger.length})` },
          { id: 'ratecards', label: `Rate Cards (${rateCards.length})` },
          { id: 'expenses', label: `WH-10 Branch Expenses (${expenses.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as any)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
              tab === t.id ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-600 border border-zinc-200 hover:bg-zinc-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'ledger' && (
        <div className="space-y-3">
          <Card className="border-zinc-200 shadow-2xs">
            <CardContent className="p-3 flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-zinc-400" />
                <Input
                  type="search"
                  placeholder="Search LR Docket, courier, debit note, or invoice..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-8 pl-8 text-xs bg-zinc-50/60"
                />
              </div>
              <Select
                aria-label="Filter reconciliation status"
                value={reconFilter}
                onChange={(e) => setReconFilter(e.target.value)}
                className="h-8 px-2.5 text-xs rounded-md border border-zinc-200 bg-zinc-50"
              >
                <option value="ALL">All Reconciliation Statuses</option>
                <option value="Over_Billed_Debit_Note">Over_Billed_Debit_Note</option>
                <option value="Ghost_Bill">Ghost_Bill</option>
                <option value="Unbilled_Accrual_60d">Unbilled_Accrual_60d</option>
                <option value="No_Rate_Card">No_Rate_Card</option>
                <option value="Reconciled">Reconciled</option>
                <option value="Pending_Bill">Pending_Bill</option>
              </Select>
            </CardContent>
          </Card>

          <Card className="border-zinc-200 shadow-2xs">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 text-center text-[11px]">#</TableHead>
                    <TableHead className="text-[11px]">LR / Mode</TableHead>
                    <TableHead className="text-[11px]">Courier &amp; Lane</TableHead>
                    <TableHead className="text-[11px] text-right">Expected vs Billed</TableHead>
                    <TableHead className="text-[11px]">Multi-Invoice Split (FR-05)</TableHead>
                    <TableHead className="text-[11px]">Audit Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingLedger ? (
                    <TableRow><TableCell colSpan={6} className="text-center py-8 text-xs text-zinc-500">Loading freight ledger...</TableCell></TableRow>
                  ) : ledgerPagination.paginatedItems.map((f, rowIdx) => (
                    <TableRow key={f.id}>
                      <TableCell className="text-center font-mono text-[11px] text-zinc-400 w-10">
                        {ledgerPagination.offset + rowIdx + 1}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-mono font-semibold text-zinc-900">{f.lr_number}</div>
                        <div className="text-[10px] text-zinc-500">{f.transport_mode} · {f.chargeable_weight_kg} kg</div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium text-zinc-900">{f.courier_name}</div>
                        <div className="text-[10px] text-zinc-500">
                          {f.origin_warehouse_name || 'Hub'} → {f.destination_zone_name || 'Zone'}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs font-mono text-right">
                        <div>Exp: {sym}{Number(f.expected_cost_inr).toLocaleString(loc)}</div>
                        <div>Bill: {sym}{Number(f.billed_amount_inr).toLocaleString(loc)}</div>
                        {Number(f.variance_inr) > 0 && (
                          <div className="text-[10px] text-rose-700 font-semibold">
                            +{sym}{Number(f.variance_inr).toLocaleString(loc)} {f.debit_note_ref ? `(${f.debit_note_ref})` : ''}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-[11px]">
                        <div className="font-mono text-[10px] text-zinc-500 mb-0.5">{f.allocation_method} Split</div>
                        {f.linked_invoices.length === 0 ? (
                          <span className="text-zinc-400">No linked invoice</span>
                        ) : (
                          f.linked_invoices.map((inv, idx) => (
                            <div key={idx} className="font-mono text-[10px] text-zinc-700">
                              {inv.invoice_number}: <strong>{sym}{Number(inv.allocated_freight).toLocaleString(loc)}</strong>
                            </div>
                          ))
                        )}
                      </TableCell>
                      <TableCell>
                        <span
                          className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-medium ${
                            f.recon_status === 'Reconciled'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : f.recon_status === 'Pending_Bill'
                              ? 'bg-blue-50 text-blue-700 border-blue-200'
                              : f.recon_status === 'Unbilled_Accrual_60d'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {f.recon_status}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {ledgerPagination.totalItems > 0 && (
              <PaginationControls
                currentPage={ledgerPagination.currentPage}
                totalPages={ledgerPagination.totalPages}
                totalItems={ledgerPagination.totalItems}
                limit={ledgerPagination.limit}
                onPageChange={ledgerPagination.setPage}
                onLimitChange={ledgerPagination.setLimit}
              />
            )}
          </Card>
        </div>
      )}

      {tab === 'ratecards' && (
        <Card className="border-zinc-200 shadow-2xs">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 text-center text-[11px]">#</TableHead>
                  <TableHead className="text-[11px]">Courier</TableHead>
                  <TableHead className="text-[11px]">Origin Warehouse → Destination Zone</TableHead>
                  <TableHead className="text-[11px] text-right">Base Slab Rate</TableHead>
                  <TableHead className="text-[11px] text-right">Extra / Kg</TableHead>
                  <TableHead className="text-[11px] text-right">Volumetric / SLA</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rateCardsPagination.paginatedItems.map((rc, idx) => (
                  <TableRow key={rc.id}>
                    <TableCell className="text-center font-mono text-[11px] text-zinc-400 w-10">
                      {rateCardsPagination.offset + idx + 1}
                    </TableCell>
                    <TableCell className="text-xs font-medium">{rc.courier_name}</TableCell>
                    <TableCell className="text-xs">{rc.origin_name} → {rc.destination_zone_name}</TableCell>
                    <TableCell className="text-xs font-mono text-right">
                      {sym}{Number(rc.base_rate_inr).toLocaleString(loc)} (≤ {rc.base_weight_kg}kg)
                    </TableCell>
                    <TableCell className="text-xs font-mono text-right">{sym}{rc.per_kg_rate_inr}/kg</TableCell>
                    <TableCell className="text-xs font-mono text-right">{rc.volumetric_divisor} · {rc.sla_days}d SLA</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {rateCardsPagination.totalItems > 0 && (
            <PaginationControls
              currentPage={rateCardsPagination.currentPage}
              totalPages={rateCardsPagination.totalPages}
              totalItems={rateCardsPagination.totalItems}
              limit={rateCardsPagination.limit}
              onPageChange={rateCardsPagination.setPage}
              onLimitChange={rateCardsPagination.setLimit}
            />
          )}
        </Card>
      )}

      {tab === 'expenses' && (
        <Card className="border-zinc-200 shadow-2xs">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 text-center text-[11px]">#</TableHead>
                  <TableHead className="text-[11px]">Expense # / Type</TableHead>
                  <TableHead className="text-[11px]">Warehouse &amp; Linked Ref</TableHead>
                  <TableHead className="text-[11px]">Description</TableHead>
                  <TableHead className="text-[11px] text-right">Amount ({sym})</TableHead>
                  <TableHead className="text-[11px]">Status</TableHead>
                  <TableHead className="text-[11px] text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {expensesPagination.paginatedItems.map((ex, idx) => (
                  <TableRow key={ex.id}>
                    <TableCell className="text-center font-mono text-[11px] text-zinc-400 w-10">
                      {expensesPagination.offset + idx + 1}
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-mono font-semibold">{ex.expense_number}</div>
                      <div className="text-[10px] text-zinc-500">{ex.expense_type}</div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div>{ex.warehouse_name}</div>
                      <div className="text-[10px] font-mono text-zinc-500">{ex.linked_ref || 'General P&L'}</div>
                    </TableCell>
                    <TableCell className="text-xs text-zinc-600">{ex.description}</TableCell>
                    <TableCell className="text-xs font-mono font-bold text-right">
                      {sym}{Number(ex.amount_inr).toLocaleString(loc)}
                    </TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-medium ${
                          ex.status === 'Approved'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : ex.status === 'Rejected'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {ex.status}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      {ex.status === 'Submitted' && canApprove && (
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="outline" onClick={() => decideExpMutation.mutate({ id: ex.id, decision: 'APPROVE' })} className="h-7 px-2 text-[11px] border-emerald-300 text-emerald-800">
                            Approve
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => decideExpMutation.mutate({ id: ex.id, decision: 'REJECT' })} className="h-7 px-2 text-[11px] border-rose-300 text-rose-700">
                            Reject
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {expensesPagination.totalItems > 0 && (
            <PaginationControls
              currentPage={expensesPagination.currentPage}
              totalPages={expensesPagination.totalPages}
              totalItems={expensesPagination.totalItems}
              limit={expensesPagination.limit}
              onPageChange={expensesPagination.setPage}
              onLimitChange={expensesPagination.setLimit}
            />
          )}
        </Card>
      )}

      {/* Modal: Reconcile Freight LR */}
      <Dialog open={isLrOpen} onClose={() => setIsLrOpen(false)} maxWidth="max-w-lg" ariaLabel="Reconcile freight LR bill">
        <DialogHeader>
          <DialogTitle>LR Freight Cost Audit &amp; Multi-Invoice Split</DialogTitle>
          <DialogDescription>Computes expected contracted baseline vs billed amount and splits cost across invoices.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const linked = [
              inv1No.trim() ? { invoice_number: inv1No.trim(), invoice_value: parseFloat(inv1Val) || 0 } : null,
              inv2No.trim() ? { invoice_number: inv2No.trim(), invoice_value: parseFloat(inv2Val) || 0 } : null,
            ].filter(Boolean) as any[]
            lrMutation.mutate({
              lr_number: lrNumber,
              courier_id: lrCourierId ? Number(lrCourierId) : undefined,
              transport_mode: lrMode,
              origin_warehouse_id: lrOriginWhId ? Number(lrOriginWhId) : undefined,
              destination_zone_id: lrDestZoneId ? Number(lrDestZoneId) : undefined,
              chargeable_weight_kg: parseFloat(lrWeight) || 0,
              billed_amount_inr: parseFloat(lrBilled) || 0,
              allocation_method: lrMethod,
              linked_invoices: linked,
            })
          }}
          className="space-y-3 py-2"
        >
          {dispatches.some((d) => d.docket_lr_number) && (
            <div>
              <Label htmlFor={`${baseId}-lrdsp`} className="text-xs">Select Dispatched LR from DB (Optional Autofill)</Label>
              <Select
                id={`${baseId}-lrdsp`}
                value=""
                onChange={(e) => {
                  const found = dispatches.find((d) => d.docket_lr_number === e.target.value)
                  if (found) {
                    setLrNumber(found.docket_lr_number || '')
                    if (found.courier_id) setLrCourierId(String(found.courier_id))
                    setLrOriginWhId(String(found.warehouse_id))
                    if (found.destination_zone_id) setLrDestZoneId(String(found.destination_zone_id))
                    if (found.invoice_number) {
                      setInv1No(found.invoice_number)
                      const matchedInv = invoices.find((iv) => iv.invoice_number === found.invoice_number)
                      if (matchedInv) setInv1Val(String(matchedInv.total_amount))
                    }
                  }
                }}
                className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1 bg-zinc-50"
              >
                <option value="">-- Autofill from Dispatched LR --</option>
                {dispatches
                  .filter((d) => d.docket_lr_number)
                  .map((d) => (
                    <option key={d.id} value={d.docket_lr_number!}>
                      {d.docket_lr_number} — {d.courier_name} ({d.customer_name})
                    </option>
                  ))}
              </Select>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label htmlFor={`${baseId}-lrn`} className="text-xs">LR / Docket # *</Label>
              <Input id={`${baseId}-lrn`} value={lrNumber} onChange={(e) => setLrNumber(e.target.value.toUpperCase())} placeholder="Enter LR / docket #" className="h-8 text-xs font-mono mt-1" required />
            </div>
            <div>
              <Label htmlFor={`${baseId}-lrmode`} className="text-xs">Mode</Label>
              <Select id={`${baseId}-lrmode`} value={lrMode} onChange={(e) => setLrMode(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1">
                <option value="Courier_Contract">Courier_Contract</option>
                <option value="Local_Tempo">Local_Tempo (FR-04)</option>
              </Select>
            </div>
            <div>
              <Label htmlFor={`${baseId}-lrcour`} className="text-xs">Courier</Label>
              <Select id={`${baseId}-lrcour`} value={lrCourierId} onChange={(e) => setLrCourierId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required={lrMode !== 'Local_Tempo'}>
                <option value="">-- Select Courier --</option>
                {couriers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-lrorig`} className="text-xs">Origin Hub *</Label>
              <Select id={`${baseId}-lrorig`} value={lrOriginWhId} onChange={(e) => setLrOriginWhId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
                <option value="">-- Select Origin Hub --</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor={`${baseId}-lrdest`} className="text-xs">Destination Zone *</Label>
              <Select id={`${baseId}-lrdest`} value={lrDestZoneId} onChange={(e) => setLrDestZoneId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
                <option value="">-- Select Zone --</option>
                {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label htmlFor={`${baseId}-lrwt`} className="text-xs">Weight (Kg) *</Label>
              <Input id={`${baseId}-lrwt`} type="number" min="1" value={lrWeight} onChange={(e) => setLrWeight(e.target.value)} placeholder="Kg" className="h-8 text-xs mt-1" required />
            </div>
            <div>
              <Label htmlFor={`${baseId}-lrbill`} className="text-xs">Carrier Billed ({sym}) *</Label>
              <Input id={`${baseId}-lrbill`} type="number" min="0" value={lrBilled} onChange={(e) => setLrBilled(e.target.value)} placeholder={`Amount ${sym}`} className="h-8 text-xs mt-1" required />
            </div>
            <div>
              <Label htmlFor={`${baseId}-lrmeth`} className="text-xs">Split Method (FR-05)</Label>
              <Select id={`${baseId}-lrmeth`} value={lrMethod} onChange={(e) => setLrMethod(e.target.value as any)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1">
                <option value="VALUE">Value Pro-Rata</option>
                <option value="EQUAL">Equal Split</option>
              </Select>
            </div>
          </div>
          <div className="p-2 rounded bg-zinc-50 border border-zinc-200 text-xs flex justify-between">
            <span>Contracted Rate-Card Baseline (DB):</span>
            {liveExpectedCost !== null ? (
              <strong className="font-mono text-emerald-700">{sym}{liveExpectedCost.toLocaleString(loc)}</strong>
            ) : (
              <span className="text-amber-700 text-[11px]">No matching DB rate card for selected lane/weight</span>
            )}
          </div>
          <div className="grid grid-cols-4 gap-2">
            <div className="col-span-2">
              <Label htmlFor={`${baseId}-i1n`} className="text-[11px]">Invoice #1</Label>
              <Input
                id={`${baseId}-i1n`}
                list={`${baseId}-inv-opt`}
                value={inv1No}
                onChange={(e) => {
                  const val = e.target.value
                  setInv1No(val)
                  const m = invoices.find((iv) => iv.invoice_number === val)
                  if (m) setInv1Val(String(m.total_amount))
                }}
                placeholder="Select or type invoice #"
                className="h-7 text-xs font-mono mt-0.5"
              />
            </div>
            <div className="col-span-2">
              <Label htmlFor={`${baseId}-i1v`} className="text-[11px]">Inv #1 Value ({sym})</Label>
              <Input id={`${baseId}-i1v`} type="number" value={inv1Val} onChange={(e) => setInv1Val(e.target.value)} placeholder="0" className="h-7 text-xs font-mono mt-0.5" />
            </div>
            <div className="col-span-2">
              <Label htmlFor={`${baseId}-i2n`} className="text-[11px]">Invoice #2 (Optional)</Label>
              <Input
                id={`${baseId}-i2n`}
                list={`${baseId}-inv-opt`}
                value={inv2No}
                onChange={(e) => {
                  const val = e.target.value
                  setInv2No(val)
                  const m = invoices.find((iv) => iv.invoice_number === val)
                  if (m) setInv2Val(String(m.total_amount))
                }}
                placeholder="Optional invoice #"
                className="h-7 text-xs font-mono mt-0.5"
              />
            </div>
            <div className="col-span-2">
              <Label htmlFor={`${baseId}-i2v`} className="text-[11px]">Inv #2 Value ({sym})</Label>
              <Input id={`${baseId}-i2v`} type="number" value={inv2Val} onChange={(e) => setInv2Val(e.target.value)} placeholder="0" className="h-7 text-xs font-mono mt-0.5" />
            </div>
            <datalist id={`${baseId}-inv-opt`}>
              {invoices.map((iv) => <option key={iv.id} value={iv.invoice_number} />)}
            </datalist>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsLrOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={lrMutation.isPending}>Audit &amp; Reconcile LR</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Modal: Rate Card */}
      <Dialog open={isRcOpen} onClose={() => setIsRcOpen(false)} maxWidth="max-w-md" ariaLabel="Add rate card">
        <DialogHeader>
          <DialogTitle>Add Contracted Lane Rate Card (FR-07)</DialogTitle>
          <DialogDescription>Used automatically to flag carrier over-billing on monthly freight bills.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            rcMutation.mutate({
              courier_id: Number(rcCourierId),
              origin_warehouse_id: Number(rcOriginId),
              destination_zone_id: Number(rcDestZoneId),
              base_weight_kg: parseFloat(rcBaseWt),
              base_rate_inr: parseFloat(rcBaseRate),
              per_kg_rate_inr: parseFloat(rcPerKg),
              sla_days: parseInt(rcSla, 10) || 1,
            })
          }}
          className="space-y-3 py-2"
        >
          <div>
            <Label htmlFor={`${baseId}-rcc`} className="text-xs">Courier *</Label>
            <Select id={`${baseId}-rcc`} value={rcCourierId} onChange={(e) => setRcCourierId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
              <option value="">-- Select Courier --</option>
              {couriers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-rco`} className="text-xs">Origin Hub *</Label>
              <Select id={`${baseId}-rco`} value={rcOriginId} onChange={(e) => setRcOriginId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
                <option value="">-- Select Hub --</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor={`${baseId}-rcz`} className="text-xs">Dest Zone *</Label>
              <Select id={`${baseId}-rcz`} value={rcDestZoneId} onChange={(e) => setRcDestZoneId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
                <option value="">-- Select Zone --</option>
                {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-2">
            <div>
              <Label htmlFor={`${baseId}-rcbw`} className="text-[11px]">Base Kg *</Label>
              <Input id={`${baseId}-rcbw`} type="number" min="1" value={rcBaseWt} onChange={(e) => setRcBaseWt(e.target.value)} placeholder="Kg" className="h-8 text-xs mt-1" required />
            </div>
            <div>
              <Label htmlFor={`${baseId}-rcbr`} className="text-[11px]">Base {sym} *</Label>
              <Input id={`${baseId}-rcbr`} type="number" min="0" value={rcBaseRate} onChange={(e) => setRcBaseRate(e.target.value)} placeholder={sym} className="h-8 text-xs mt-1" required />
            </div>
            <div>
              <Label htmlFor={`${baseId}-rcpk`} className="text-[11px]">Per Kg {sym} *</Label>
              <Input id={`${baseId}-rcpk`} type="number" min="0" step="0.5" value={rcPerKg} onChange={(e) => setRcPerKg(e.target.value)} placeholder={`${sym}/kg`} className="h-8 text-xs mt-1" required />
            </div>
            <div>
              <Label htmlFor={`${baseId}-rcsl`} className="text-[11px]">SLA Days *</Label>
              <Input id={`${baseId}-rcsl`} type="number" min="1" value={rcSla} onChange={(e) => setRcSla(e.target.value)} placeholder="Days" className="h-8 text-xs mt-1" required />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsRcOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={rcMutation.isPending}>Save Rate Card</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Modal: WH-10 Expense Claim */}
      <Dialog open={isExpOpen} onClose={() => setIsExpOpen(false)} maxWidth="max-w-md" ariaLabel="Log warehouse expense">
        <DialogHeader>
          <DialogTitle>Log Warehouse / Delivery Expense (WH-10)</DialogTitle>
          <DialogDescription>Allocate loading, local tempo, or branch purchase claims to invoice, ticket, or P&amp;L.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            expMutation.mutate({
              warehouse_id: Number(expWhId),
              expense_type: expType,
              linked_ref: expRef || undefined,
              description: expDesc,
              amount_inr: parseFloat(expAmt) || 0,
            })
          }}
          className="space-y-3 py-2"
        >
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-exwh`} className="text-xs">Warehouse *</Label>
              <Select id={`${baseId}-exwh`} value={expWhId} onChange={(e) => setExpWhId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
                <option value="">-- Select Warehouse --</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor={`${baseId}-extype`} className="text-xs">Category</Label>
              <Select id={`${baseId}-extype`} value={expType} onChange={(e) => setExpType(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1">
                <option value="Delivery_Expense">Delivery_Expense</option>
                <option value="Warehouse_Expense">Warehouse_Expense</option>
                <option value="Local_Purchase_Claim">Local_Purchase_Claim</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-exref`} className="text-xs">Invoice / Ticket / Ref</Label>
              <Input id={`${baseId}-exref`} list={`${baseId}-dsp-opt`} value={expRef} onChange={(e) => setExpRef(e.target.value)} placeholder="Optional linked dispatch or order #" className="h-8 text-xs font-mono mt-1" />
              <datalist id={`${baseId}-dsp-opt`}>
                {dispatches.map((d) => <option key={d.id} value={d.dispatch_number} />)}
              </datalist>
            </div>
            <div>
              <Label htmlFor={`${baseId}-examt`} className="text-xs">Amount ({sym}) *</Label>
              <Input id={`${baseId}-examt`} type="number" min="1" value={expAmt} onChange={(e) => setExpAmt(e.target.value)} className="h-8 text-xs mt-1" required />
            </div>
          </div>
          <div>
            <Label htmlFor={`${baseId}-exdesc`} className="text-xs">Description *</Label>
            <Input id={`${baseId}-exdesc`} value={expDesc} onChange={(e) => setExpDesc(e.target.value)} required className="h-8 text-xs mt-1" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsExpOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={expMutation.isPending}>Submit Expense</Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  )
}
