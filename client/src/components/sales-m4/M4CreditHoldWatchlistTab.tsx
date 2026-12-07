import { useId, useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  PauseCircle,
  PlayCircle,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import { customerApi, salesOrderM4Api } from '@/api/services'
import { useAuthStore } from '@/store/authStore'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PaginationControls } from '@/components/ui/pagination'
import { formatCurrency, formatDate } from '@/lib/utils'
import { M4_SUPPLY_TYPE_LIST, M4_HOLD_REASON_LABELS, getSupplyTypeMeta } from './m4Constants'
import type { CreditScreeningResult, Customer, Order } from '@/types'

import { Select } from '@/components/ui/searchable-select'
interface M4CreditHoldWatchlistTabProps {
  onOpenCfoOverride: (order: Order) => void
  onOpenPlaceHold: (order: Order) => void
  onOpenReleaseHold: (order: Order) => void
}

export function M4CreditHoldWatchlistTab({
  onOpenCfoOverride,
  onOpenPlaceHold,
  onOpenReleaseHold,
}: M4CreditHoldWatchlistTabProps) {
  const { canCfoWriteOffClaims } = useAuthStore()
  const custSelectId = useId()
  const typeSelectId = useId()
  const amtInputId = useId()

  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)

  const [simCustomerId, setSimCustomerId] = useState<number>(0)
  const [simSupplyType, setSimSupplyType] = useState<string>('New_Equipment')
  const [simAmount, setSimAmount] = useState<string>('125000')
  const [simResult, setSimResult] = useState<CreditScreeningResult | null>(null)
  const [simError, setSimError] = useState<string | null>(null)

  const { data: customers = [] } = useQuery<Customer[]>({
    queryKey: ['customers', 'all'],
    queryFn: () => customerApi.getAll({ all: true }) as Promise<Customer[]>,
  })

  const { data: watchlistData, isLoading } = useQuery({
    queryKey: ['sales-m4', 'sla-watchlist', page, limit],
    queryFn: () => salesOrderM4Api.getSlaWatchlist({ page, limit }),
  })

  const simulateMutation = useMutation({
    mutationFn: () =>
      salesOrderM4Api.screenCredit({
        customer_id: simCustomerId,
        order_amount: Number(simAmount) || 0,
        supply_type: simSupplyType,
      }),
    onSuccess: (res) => {
      setSimError(null)
      setSimResult(res)
    },
    onError: (err: any) => {
      setSimError(err?.response?.data?.message || err.message || 'Credit screening failed')
    },
  })

  const handleSimulate = (e: React.FormEvent) => {
    e.preventDefault()
    if (!simCustomerId) {
      setSimError('Select a customer account to simulate Gate 1.4 credit screening.')
      return
    }
    simulateMutation.mutate()
  }

  return (
    <div className="space-y-6">
      {/* SO-10 Real-Time Credit Screening Simulator */}
      <Card>
        <CardHeader className="border-b border-slate-100 pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Activity className="w-4 h-4 text-indigo-600" />
                Gate 1.4 Automated Credit &amp; Overdue Screening Simulator (SO-10)
              </CardTitle>
              <CardDescription>
                Evaluate approved buyer credit ceiling, live unpaid overdue invoices, and projected exposure before SO release
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-4 space-y-4">
          <form onSubmit={handleSimulate} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div className="space-y-1">
              <Label htmlFor={custSelectId}>Customer Account *</Label>
              <Select
                id={custSelectId}
                value={simCustomerId}
                onChange={(e) => setSimCustomerId(Number(e.target.value))}
                className="w-full h-8 text-xs border-b border-zinc-300 bg-transparent focus:outline-none focus:border-zinc-900"
              >
                <option value={0}>-- Choose Buyer Account --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.company ? `(${c.company})` : ''}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor={typeSelectId}>Supply Type Classification</Label>
              <Select
                id={typeSelectId}
                value={simSupplyType}
                onChange={(e) => setSimSupplyType(e.target.value)}
                className="w-full h-8 text-xs border-b border-zinc-300 bg-transparent focus:outline-none focus:border-zinc-900"
              >
                {M4_SUPPLY_TYPE_LIST.map((st) => (
                  <option key={st.key} value={st.key}>
                    {st.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor={amtInputId}>Proposed Order Value</Label>
              <Input
                id={amtInputId}
                type="number"
                min={0}
                step="0.01"
                value={simAmount}
                onChange={(e) => setSimAmount(e.target.value)}
              />
            </div>

            <div>
              <Button type="submit" isLoading={simulateMutation.isPending} className="w-full">
                Run Credit Screening Check
              </Button>
            </div>
          </form>

          {simError && (
            <div role="status" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-md p-2.5">
              {simError}
            </div>
          )}

          {simResult && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {simResult.requires_cfo_override ? (
                    <ShieldAlert className="w-5 h-5 text-rose-600" />
                  ) : (
                    <ShieldCheck className="w-5 h-5 text-emerald-600" />
                  )}
                  <span className="font-bold text-sm text-slate-900">
                    Gate Outcome: {simResult.screening_result.replace(/_/g, ' ')}
                  </span>
                </div>
                <Badge
                  variant={
                    simResult.requires_cfo_override
                      ? 'destructive'
                      : simResult.screening_result === 'Bypassed_Opex'
                        ? 'info'
                        : 'success'
                  }
                >
                  {simResult.credit_check_status}
                </Badge>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div className="bg-white rounded-lg p-2.5 border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-500 font-semibold">Credit Limit</div>
                  <div className="font-bold text-slate-900 mt-0.5">{formatCurrency(simResult.credit_limit)}</div>
                </div>
                <div className="bg-white rounded-lg p-2.5 border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-500 font-semibold">Current Outstanding</div>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {formatCurrency(simResult.current_outstanding)}
                  </div>
                </div>
                <div className="bg-white rounded-lg p-2.5 border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-500 font-semibold">Overdue Unpaid</div>
                  <div
                    className={`font-bold mt-0.5 ${
                      simResult.overdue_amount > 0 ? 'text-rose-600' : 'text-emerald-700'
                    }`}
                  >
                    {formatCurrency(simResult.overdue_amount)} ({simResult.overdue_invoice_count})
                  </div>
                </div>
                <div className="bg-white rounded-lg p-2.5 border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-500 font-semibold">Projected Exposure</div>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {formatCurrency(simResult.projected_exposure)}
                  </div>
                </div>
                <div className="bg-white rounded-lg p-2.5 border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-500 font-semibold">Utilization</div>
                  <div
                    className={`font-bold mt-0.5 ${
                      simResult.utilization_pct > 100 ? 'text-rose-600' : 'text-slate-900'
                    }`}
                  >
                    {simResult.utilization_pct}%
                  </div>
                </div>
              </div>

              {simResult.blocking_reason && (
                <div className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-md p-2.5 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{simResult.blocking_reason}</span>
                </div>
              )}

              {simResult.overdue_invoices.length > 0 && (
                <div className="text-[11px] text-slate-700 space-y-1">
                  <div className="font-semibold text-rose-700">Overdue Invoices Causing Block:</div>
                  <div className="flex flex-wrap gap-2">
                    {simResult.overdue_invoices.map((ov) => (
                      <span
                        key={ov.id}
                        className="px-2 py-0.5 rounded bg-white border border-rose-200 font-mono text-[10px]"
                      >
                        {ov.invoice_number} — {formatCurrency(ov.balance_due)} ({ov.days_overdue}d overdue)
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* SO-12 Hold Periods & Net SLA Aging Watchlist */}
      <Card>
        <CardHeader className="border-b border-slate-100 pb-3">
          <CardTitle className="text-base">
            Net SLA Aging &amp; Active Hold Watchlist (SO-12)
          </CardTitle>
          <CardDescription>
            Gross Age − Hold Days = Net SLA Operating Aging. Active holds exceeding 7 calendar days trigger Executive Watchlist flags.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table tableKey="sales_m4_sla_watchlist">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-center">#</TableHead>
                <TableHead>Order #</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Supply Type</TableHead>
                <TableHead>Hold / Credit State</TableHead>
                <TableHead className="text-right">Gross Age</TableHead>
                <TableHead className="text-right">Hold Days</TableHead>
                <TableHead className="text-right">Net SLA</TableHead>
                <TableHead>Watchlist (&gt;7d)</TableHead>
                <TableHead className="text-right">Governance Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-28 text-center text-slate-500">
                    Calculating SLA aging metrics...
                  </TableCell>
                </TableRow>
              ) : !watchlistData || watchlistData.data.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-28 text-center text-slate-500">
                    No Sales Orders found for SLA monitoring.
                  </TableCell>
                </TableRow>
              ) : (
                watchlistData.data.map((order, idx) => {
                  const isHold = Boolean(order.is_on_hold) || order.status === 'on_hold'
                  const sla = order.sla || {
                    gross_age_days: 0,
                    hold_days: 0,
                    active_hold_days: 0,
                    net_operating_aging_days: 0,
                    sla_watchlist: false,
                  }
                  const stMeta = getSupplyTypeMeta(order.supply_type)
                  const isCreditOrEpcHold =
                    ['Blocked_Overdue', 'Blocked_Limit', 'Blocked_EPC'].includes(
                      order.credit_check_status || ''
                    ) ||
                    ['Credit_Exposure', 'Overdue_Invoice', 'CFO_EPC_Signoff'].includes(
                      order.hold_reason || ''
                    )

                  return (
                    <TableRow key={order.id}>
                      <TableCell className="text-center font-mono text-xs text-slate-400">
                        {(watchlistData.pagination.page - 1) * watchlistData.pagination.limit + idx + 1}
                      </TableCell>
                      <TableCell className="font-mono text-xs font-bold text-blue-600">
                        <div>{order.order_number}</div>
                        <div className="text-[10px] text-slate-400 font-sans font-normal">
                          {formatDate(order.created_at)}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs font-medium text-slate-900">
                        <div>{order.customer_name}</div>
                        <div className="text-[10px] text-slate-500">{formatCurrency(order.grand_total)}</div>
                      </TableCell>
                      <TableCell>
                        <span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-semibold border ${stMeta.badgeClass}`}>
                          {stMeta.label}
                        </span>
                      </TableCell>
                      <TableCell className="text-xs">
                        {isHold ? (
                          <div className="space-y-0.5">
                            <Badge variant="destructive">ON HOLD</Badge>
                            <div className="text-[10px] text-rose-700 font-medium">
                              {M4_HOLD_REASON_LABELS[order.hold_reason || ''] || order.hold_reason || order.credit_check_status}
                            </div>
                          </div>
                        ) : order.cfo_override_hash ? (
                          <div className="space-y-0.5">
                            <Badge variant="warning">CFO OVERRIDE</Badge>
                            <div
                              className="text-[10px] font-mono text-slate-500 truncate max-w-[130px]"
                              title={order.cfo_override_hash}
                            >
                              SHA:{order.cfo_override_hash.slice(0, 10)}...
                            </div>
                          </div>
                        ) : (
                          <Badge variant="success">{order.credit_check_status || 'Cleared'}</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs">{sla.gross_age_days}d</TableCell>
                      <TableCell className="text-right font-mono text-xs text-amber-700 font-semibold">
                        {sla.hold_days}d
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs font-bold text-slate-900">
                        {sla.net_operating_aging_days}d
                      </TableCell>
                      <TableCell>
                        {sla.sla_watchlist ? (
                          <Badge variant="destructive">
                            <AlertTriangle className="w-3 h-3 mr-1" />
                            WATCHLIST ({sla.active_hold_days}d)
                          </Badge>
                        ) : isHold ? (
                          <span className="text-[11px] text-amber-700 font-medium">
                            Active {sla.active_hold_days}d
                          </span>
                        ) : (
                          <span className="inline-flex items-center text-[11px] text-emerald-700">
                            <CheckCircle2 className="w-3 h-3 mr-1" /> Normal
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right space-x-1">
                        {isHold && isCreditOrEpcHold && canCfoWriteOffClaims() && (
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => onOpenCfoOverride(order)}
                          >
                            <KeyRound className="w-3 h-3 mr-1" />
                            CFO Override
                          </Button>
                        )}
                        {isHold && !isCreditOrEpcHold && (
                          <Button
                            size="sm"
                            variant="success"
                            onClick={() => onOpenReleaseHold(order)}
                          >
                            <PlayCircle className="w-3 h-3 mr-1" />
                            Release Hold
                          </Button>
                        )}
                        {!isHold && order.status !== 'invoiced' && order.status !== 'rejected' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onOpenPlaceHold(order)}
                          >
                            <PauseCircle className="w-3 h-3 mr-1" />
                            Place Hold
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>

          {watchlistData && (
            <PaginationControls
              currentPage={watchlistData.pagination.page}
              totalPages={watchlistData.pagination.total_pages}
              totalItems={watchlistData.pagination.total}
              limit={watchlistData.pagination.limit}
              onPageChange={setPage}
              onLimitChange={(l) => {
                setLimit(l)
                setPage(1)
              }}
            />
          )}
        </CardContent>
      </Card>
    </div>
  )
}
