import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  CheckCircle2,
  Clock,
  FileText,
  IndianRupee,
  Layers,
  MapPin,
  Package,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  TrendingUp,
  Truck,
  Users,
} from 'lucide-react'
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { DashboardMetrics } from '@/types'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { formatCurrency } from '@/lib/utils'

interface Props {
  data: DashboardMetrics
  currencySymbol: string
  isFetching: boolean
  onRefresh: () => void
}

const STATUS_COLORS: Record<string, string> = {
  draft: '#94a3b8',
  pending_approval: '#f59e0b',
  approved: '#2563eb',
  invoiced: '#10b981',
  on_hold: '#f97316',
  rejected: '#ef4444',
}

const SUPPLY_COLORS: Record<string, string> = {
  New_Equipment: '#2563eb',
  Solar_EPC: '#0ea5e9',
  Recurring_AMC: '#10b981',
  Branch_Transfer: '#8b5cf6',
}

const BIN_COLORS: Record<string, string> = {
  GOOD_STOCK: '#10b981',
  STANDBY_BUFFER: '#0ea5e9',
  NEED_TO_REPAIR: '#f59e0b',
  SCRAP_STOCK: '#ef4444',
}

const COVERAGE_META: Record<string, { label: string; color: string }> = {
  IN_WARRANTY: { label: 'In Warranty', color: 'bg-emerald-500' },
  AMC_ACTIVE: { label: 'AMC Active', color: 'bg-blue-600' },
  OUT_OF_WARRANTY: { label: 'Out of Warranty', color: 'bg-amber-500' },
}

function formatCompactInr(val: number, symbol = '₹'): string {
  const abs = Math.abs(val)
  if (abs >= 1e7) return `${symbol}${(val / 1e7).toFixed(2)}Cr`
  if (abs >= 1e5) return `${symbol}${(val / 1e5).toFixed(1)}L`
  if (abs >= 1e3) return `${symbol}${(val / 1e3).toFixed(1)}K`
  return `${symbol}${Math.round(val)}`
}

function formatStatusLabel(raw: string): string {
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

export function EnterpriseOverviewSection({ data, currencySymbol, isFetching, onRefresh }: Props) {
  const [trendMode, setTrendMode] = useState<'daily' | 'monthly'>('daily')
  const [catMode, setCatMode] = useState<'value' | 'skus'>('value')
  const [mixMode, setMixMode] = useState<'status' | 'supply'>('status')
  const [feedTab, setFeedTab] = useState<'invoices' | 'orders'>('invoices')

  const kpis = data.kpis
  const dailyPulse = data.daily_pulse || []
  const monthlyTrend = data.monthly_trend || []
  const trendData: Array<{
    label: string
    orders_count: number
    order_value: number
    invoiced_value: number
    collected_value: number
  }> = trendMode === 'daily' ? dailyPulse : monthlyTrend

  const funnel = data.commercial_funnel || []
  const maxFunnelVal = useMemo(
    () => Math.max(1, ...funnel.map((s) => Number(s.value) || 0)),
    [funnel]
  )

  const pieData = useMemo(() => {
    if (mixMode === 'status') {
      return (data.status_distribution || []).map((s) => ({
        name: formatStatusLabel(s.status),
        value: Number(s.count),
        amount: Number(s.value || 0),
        color: STATUS_COLORS[s.status] || '#64748b',
      }))
    }
    return (data.supply_type_mix || []).map((s) => ({
      name: formatStatusLabel(s.supply_type),
      value: Number(s.count),
      amount: Number(s.value || 0),
      color: SUPPLY_COLORS[s.supply_type] || '#64748b',
    }))
  }, [mixMode, data.status_distribution, data.supply_type_mix])

  const categoryData = useMemo(() => {
    const rows = [...(data.category_breakdown || [])]
    if (catMode === 'skus') {
      return rows
        .sort((a, b) => Number(b.item_count) - Number(a.item_count))
        .slice(0, 8)
        .map((c) => ({
          ...c,
          shortName: c.category.length > 14 ? `${c.category.slice(0, 13)}…` : c.category,
        }))
    }
    return rows.slice(0, 8).map((c) => ({
      ...c,
      shortName: c.category.length > 14 ? `${c.category.slice(0, 13)}…` : c.category,
    }))
  }, [data.category_breakdown, catMode])

  const binChartData = useMemo(
    () =>
      (data.inventory_bin_health || []).map((b) => ({
        name: b.bin_type.replace('_STOCK', '').replace('_BUFFER', '').replace('NEED_TO_', ''),
        fullLabel: formatStatusLabel(b.bin_type),
        units: Number(b.units || 0),
        reserved: Number(b.reserved_units || 0),
        color: BIN_COLORS[b.bin_type] || '#64748b',
      })),
    [data.inventory_bin_health]
  )

  const totalAssetCoverage = useMemo(
    () => Math.max(1, (data.site_coverage_split || []).reduce((acc, s) => acc + Number(s.count || 0), 0)),
    [data.site_coverage_split]
  )

  const avgOrderTicket = kpis.total_orders > 0 ? kpis.order_book_value / kpis.total_orders : 0

  return (
    <div className="space-y-5">
      {/* Live Pulse & Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-gradient-to-r from-slate-900 via-slate-900 to-blue-950 px-4 py-2.5 text-white shadow-sm">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            Live Multi-Module Pulse
          </span>
          <span className="text-slate-300">
            <strong className="text-white">{kpis.active_customers}</strong> Customers ·{' '}
            <strong className="text-white">{kpis.total_skus}</strong> SKUs ·{' '}
            <strong className="text-white">{kpis.active_sites}</strong> Permanent Sites
          </span>
          <Link
            to="/audit-logs"
            className="hidden md:inline-flex items-center gap-1.5 text-slate-300 hover:text-white transition-colors"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
            {data.telemetry_snapshot?.api_calls_24h || 0} API calls (24h) ·{' '}
            {data.telemetry_snapshot?.audit_events_7d || 0} Audit events (7d) ·{' '}
            {data.telemetry_snapshot?.downloads_7d || 0} Exports
          </Link>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={isFetching}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-semibold text-slate-100 hover:bg-slate-700 transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${isFetching ? 'animate-spin' : ''}`} />
          Sync Live Metrics
        </button>
      </div>

      {/* Row 1: 4 Primary Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <article className="min-w-0">
          <Card className="h-full border-slate-200 shadow-xs hover:border-blue-300 transition-colors">
            <CardHeader className="flex flex-row items-center justify-between pb-1.5">
              <CardTitle className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Order Book &amp; Funnel
              </CardTitle>
              <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                <ShoppingBag className="w-4 h-4" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-slate-900 tabular-nums">
                {formatCurrency(kpis.order_book_value)}
              </div>
              <div className="mt-1.5 flex items-center justify-between text-xs text-slate-600">
                <span>
                  <strong className="text-slate-900">{kpis.total_orders}</strong> Orders · Avg{' '}
                  {formatCompactInr(avgOrderTicket, currencySymbol)}
                </span>
                <Link to="/orders" className="text-blue-600 font-medium hover:underline inline-flex items-center">
                  Orders <ArrowUpRight className="w-3 h-3 ml-0.5" />
                </Link>
              </div>
              <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                <span>Active Lead Pipeline ({kpis.leads_count})</span>
                <span className="font-semibold text-blue-700">{formatCompactInr(kpis.pipeline_value, currencySymbol)}</span>
              </div>
            </CardContent>
          </Card>
        </article>

        <article className="min-w-0">
          <Card className="h-full border-slate-200 shadow-xs hover:border-emerald-300 transition-colors">
            <CardHeader className="flex flex-row items-center justify-between pb-1.5">
              <CardTitle className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Billed &amp; AR Collection
              </CardTitle>
              <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <IndianRupee className="w-4 h-4" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-2xl font-bold text-slate-900 tabular-nums">
                  {formatCurrency(kpis.total_revenue)}
                </div>
                <Badge variant={kpis.collection_rate_pct >= 60 ? 'success' : 'warning'} className="text-[10px]">
                  {kpis.collection_rate_pct}% collected
                </Badge>
              </div>
              <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${Math.min(100, Math.max(4, kpis.collection_rate_pct))}%` }}
                />
              </div>
              <div className="mt-2 pt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                <span>Collected: <strong className="text-emerald-700">{formatCurrency(kpis.collected_amount)}</strong></span>
                <span>AR Due: <strong className="text-amber-700">{formatCurrency(kpis.outstanding_ar)}</strong></span>
              </div>
            </CardContent>
          </Card>
        </article>

        <article className="min-w-0">
          <Card className="h-full border-slate-200 shadow-xs hover:border-amber-300 transition-colors">
            <CardHeader className="flex flex-row items-center justify-between pb-1.5">
              <CardTitle className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Approvals &amp; Governance
              </CardTitle>
              <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                <Clock className="w-4 h-4" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-2xl font-bold text-slate-900 tabular-nums">
                  {kpis.pending_approvals + kpis.ss3_pending_approvals}
                </div>
                <Badge variant={kpis.ss3_overdue > 0 ? 'destructive' : 'secondary'} className="text-[10px]">
                  {kpis.ss3_overdue} SLA Breach
                </Badge>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-xs text-slate-600">
                <span>
                  <strong className="text-slate-900">{kpis.pending_approvals}</strong> Orders ·{' '}
                  <strong className="text-slate-900">{kpis.ss3_pending_approvals}</strong> SS3 Chains
                </span>
                <Link to="/approvals" className="text-blue-600 font-medium hover:underline inline-flex items-center">
                  Inbox <ArrowUpRight className="w-3 h-3 ml-0.5" />
                </Link>
              </div>
              <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                <span>Quotes Below MSP Floor</span>
                <span className={`font-semibold ${kpis.below_msp_quotes > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                  {kpis.below_msp_quotes} flagged
                </span>
              </div>
            </CardContent>
          </Card>
        </article>

        <article className="min-w-0">
          <Card className="h-full border-slate-200 shadow-xs hover:border-rose-300 transition-colors">
            <CardHeader className="flex flex-row items-center justify-between pb-1.5">
              <CardTitle className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Sites, Assets &amp; Temp Risk
              </CardTitle>
              <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <MapPin className="w-4 h-4" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-2xl font-bold text-slate-900 tabular-nums">
                  {kpis.active_sites} <span className="text-sm font-medium text-slate-500">Sites</span> /{' '}
                  {kpis.total_assets} <span className="text-sm font-medium text-slate-500">Assets</span>
                </div>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-xs text-slate-600">
                <span>
                  <strong className={kpis.open_temp_sites > 0 ? 'text-amber-700' : 'text-slate-900'}>
                    {kpis.open_temp_sites}
                  </strong>{' '}
                  Open Temp Sites
                </span>
                <Link to="/sites" className="text-blue-600 font-medium hover:underline inline-flex items-center">
                  Manage <ArrowUpRight className="w-3 h-3 ml-0.5" />
                </Link>
              </div>
              <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                <span>Emergency Cost Exposure</span>
                <span className="font-semibold text-amber-700">{formatCurrency(kpis.temp_exposure_inr)}</span>
              </div>
            </CardContent>
          </Card>
        </article>
      </div>

      {/* Cross-Module Quick Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Link
          to="/sales"
          className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 hover:border-blue-300 hover:bg-blue-50/20 transition-colors"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Quotes Issued</span>
            <FileText className="w-3.5 h-3.5 text-blue-600" />
          </div>
          <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
            {formatCompactInr(kpis.quotes_total_val, currencySymbol)}
          </div>
        </Link>

        <Link
          to="/inventory"
          className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 hover:border-emerald-300 hover:bg-emerald-50/20 transition-colors"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Warehouse Bin Units</span>
            <Boxes className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
            {kpis.inventory_bin_units.toLocaleString('en-IN')} units
          </div>
        </Link>

        <Link
          to="/inventory/dispatch"
          className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 hover:border-amber-300 hover:bg-amber-50/20 transition-colors"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Dispatches / Delayed</span>
            <Truck className="w-3.5 h-3.5 text-amber-600" />
          </div>
          <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
            {kpis.total_dispatches}{' '}
            <span className={`text-xs font-semibold ${kpis.delayed_dispatches > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
              ({kpis.delayed_dispatches} alert)
            </span>
          </div>
        </Link>

        <Link
          to="/inventory/freight"
          className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 hover:border-indigo-300 hover:bg-indigo-50/20 transition-colors"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Freight Variance</span>
            <Activity className="w-3.5 h-3.5 text-indigo-600" />
          </div>
          <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
            {formatCurrency(kpis.freight_variance_inr)}
          </div>
        </Link>

        <Link
          to="/products"
          className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 hover:border-rose-300 hover:bg-rose-50/20 transition-colors"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Reorder Alert SKUs</span>
            <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
          </div>
          <div className="mt-1 text-base font-bold text-rose-600 tabular-nums">
            {kpis.low_stock_count} <span className="text-xs font-normal text-slate-400">/ {kpis.total_skus}</span>
          </div>
        </Link>

        <Link
          to="/audit-logs"
          className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 hover:border-slate-400 hover:bg-slate-50 transition-colors"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Audit &amp; Exports (7d)</span>
            <ShieldCheck className="w-3.5 h-3.5 text-slate-700" />
          </div>
          <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
            {data.telemetry_snapshot?.audit_events_7d || 0}{' '}
            <span className="text-xs font-normal text-slate-500">
              ({data.telemetry_snapshot?.downloads_7d || 0} DL)
            </span>
          </div>
        </Link>
      </div>

      {/* Row 2: Order/Revenue Momentum & Commercial Conversion Funnel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-8 min-w-0 border-slate-200 shadow-xs">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2">
            <div>
              <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-blue-600" />
                Order Book, Invoicing &amp; Cashflow Momentum
              </CardTitle>
              <CardDescription>
                Multi-series comparison of Sales Orders, Authoritative Billing &amp; Cash Collected
              </CardDescription>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 self-start">
              <button
                type="button"
                onClick={() => setTrendMode('daily')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  trendMode === 'daily' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Daily Pulse
              </button>
              <button
                type="button"
                onClick={() => setTrendMode('monthly')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  trendMode === 'monthly' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Monthly Trend
              </button>
            </div>
          </CardHeader>
          <CardContent className="h-80 pt-2">
            {trendData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={trendData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <defs>
                    <linearGradient id="orderAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={{ stroke: '#cbd5e1' }} />
                  <YAxis
                    yAxisId="left"
                    tickFormatter={(v) => formatCompactInr(Number(v), currencySymbol)}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    width={58}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    width={32}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: 'none',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                    formatter={(val: any, name: any) => {
                      if (name === 'Orders Count') return [val, name]
                      return [formatCurrency(Number(val)), name]
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                  <Area
                    yAxisId="left"
                    type="monotone"
                    dataKey="order_value"
                    name="Order Book Value"
                    stroke="#2563eb"
                    strokeWidth={2.2}
                    fill="url(#orderAreaGrad)"
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="invoiced_value"
                    name="Invoiced Revenue"
                    fill="#10b981"
                    radius={[4, 4, 0, 0]}
                    barSize={20}
                  />
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="collected_value"
                    name="Collected Cash"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="orders_count"
                    name="Orders Count"
                    stroke="#8b5cf6"
                    strokeDasharray="4 4"
                    strokeWidth={1.75}
                    dot={{ r: 2.5 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-slate-400">
                No order or billing activity recorded yet
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-4 min-w-0 border-slate-200 shadow-xs flex flex-col justify-between">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold text-slate-900">
              End-to-End Commercial Funnel
            </CardTitle>
            <CardDescription>Pipeline progression from Sales Leads to Cash Collection</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3.5">
            {funnel.map((step, idx) => {
              const barPct = step.value > 0 ? Math.max(8, Math.round((Math.log10(step.value + 1) / Math.log10(maxFunnelVal + 1)) * 100)) : 4
              const colors = [
                'bg-indigo-600',
                'bg-blue-600',
                'bg-sky-600',
                'bg-emerald-600',
                'bg-teal-600',
              ]
              return (
                <div key={step.stage} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                      <span className="font-mono text-[10px] text-slate-400">0{idx + 1}</span>
                      {step.stage}
                    </span>
                    <span className="text-slate-600 tabular-nums">
                      <strong className="text-slate-900">{step.count}</strong> ·{' '}
                      {formatCurrency(step.value)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${colors[idx % colors.length]} transition-all`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              )
            })}
            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
              <span>Pipeline Lead-to-Order Ratio</span>
              <span className="font-semibold text-slate-800">
                {funnel[0]?.count ? `${Math.round(((funnel[2]?.count || 0) / funnel[0].count) * 100)}% volume` : '—'}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Row 3: Order Mix Donut, Category Depth & Warehouse/Field Health */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 4-col Order Mix Donut */}
        <Card className="lg:col-span-4 min-w-0 border-slate-200 shadow-xs">
          <CardHeader className="flex flex-row items-start justify-between gap-2 pb-1">
            <div>
              <CardTitle className="text-base font-semibold text-slate-900">
                {mixMode === 'status' ? 'Order Workflow Mix' : 'Supply Stream Mix'}
              </CardTitle>
              <CardDescription>Orders count &amp; revenue concentration</CardDescription>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setMixMode('status')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                  mixMode === 'status' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                }`}
              >
                Status
              </button>
              <button
                type="button"
                onClick={() => setMixMode('supply')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                  mixMode === 'supply' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                }`}
              >
                Supply
              </button>
            </div>
          </CardHeader>
          <CardContent className="pt-1">
            {pieData.length > 0 ? (
              <div className="space-y-2">
                <div className="h-52 relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieData}
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={78}
                        paddingAngle={3}
                        dataKey="value"
                      >
                        {pieData.map((entry, idx) => (
                          <Cell key={idx} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val: any, _name: any, item: any) => [
                          `${val} orders (${formatCurrency(item?.payload?.amount || 0)})`,
                          item?.payload?.name,
                        ]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-xl font-bold text-slate-900 tabular-nums">{kpis.total_orders}</span>
                    <span className="text-[10px] uppercase tracking-wide text-slate-500">Orders</span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  {pieData.map((p) => (
                    <div
                      key={p.name}
                      className="flex items-center justify-between rounded-md border border-slate-100 bg-slate-50/70 px-2 py-1"
                    >
                      <span className="flex items-center gap-1.5 truncate text-slate-700">
                        <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                        <span className="truncate">{p.name}</span>
                      </span>
                      <span className="font-semibold text-slate-900 ml-1 tabular-nums">{p.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="h-60 flex items-center justify-center text-sm text-slate-400">No orders found</div>
            )}
          </CardContent>
        </Card>

        {/* 4-col Category Valuation / SKU Catalog Chart */}
        <Card className="lg:col-span-4 min-w-0 border-slate-200 shadow-xs">
          <CardHeader className="flex flex-row items-start justify-between gap-2 pb-1">
            <div>
              <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-blue-600" />
                Product Category Portfolio
              </CardTitle>
              <CardDescription>
                {catMode === 'value' ? 'Top categories by inventory value' : 'Catalog depth (SKUs per category)'}
              </CardDescription>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setCatMode('value')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                  catMode === 'value' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                }`}
              >
                Value (₹)
              </button>
              <button
                type="button"
                onClick={() => setCatMode('skus')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                  catMode === 'skus' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                }`}
              >
                SKUs
              </button>
            </div>
          </CardHeader>
          <CardContent className="h-72 pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryData} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis
                  type="number"
                  tickFormatter={(v) =>
                    catMode === 'value' ? formatCompactInr(Number(v), currencySymbol) : String(v)
                  }
                  tick={{ fontSize: 10, fill: '#64748b' }}
                />
                <YAxis
                  type="category"
                  dataKey="shortName"
                  width={102}
                  tick={{ fontSize: 10.5, fill: '#334155' }}
                />
                <Tooltip
                  formatter={(val: any, _n: any, props: any) => [
                    catMode === 'value'
                      ? `${formatCurrency(Number(val))} (${props?.payload?.item_count || 0} SKUs)`
                      : `${val} SKUs (Margin ~${props?.payload?.avg_margin_pct || 0}%)`,
                    props?.payload?.category,
                  ]}
                />
                <Bar
                  dataKey={catMode === 'value' ? 'inventory_value' : 'item_count'}
                  fill={catMode === 'value' ? '#2563eb' : '#0ea5e9'}
                  radius={[0, 4, 4, 0]}
                  barSize={16}
                />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* 4-col Warehouse Bin Health + Field SLA & Coverage */}
        <Card className="lg:col-span-4 min-w-0 border-slate-200 shadow-xs flex flex-col justify-between">
          <CardHeader className="pb-1">
            <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-1.5">
              <Boxes className="w-4 h-4 text-emerald-600" />
              Warehouse Bins &amp; Site Asset Mix
            </CardTitle>
            <CardDescription>{kpis.inventory_bin_units.toLocaleString('en-IN')}-unit bin health, dispatch SLA &amp; asset coverage</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 pt-1">
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={binChartData} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 10.5, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} />
                  <Tooltip
                    formatter={(val: any, _n: any, props: any) => [
                      `${val} units (${props?.payload?.reserved || 0} reserved)`,
                      props?.payload?.fullLabel,
                    ]}
                  />
                  <Bar dataKey="units" radius={[4, 4, 0, 0]} barSize={28}>
                    {binChartData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Site Asset Coverage Stacked Bar */}
            <div className="space-y-1.5 pt-1 border-t border-slate-100">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
                <span>Site Asset Coverage Split</span>
                <span>{kpis.total_assets} assets</span>
              </div>
              <div className="flex h-2 w-full rounded-full overflow-hidden bg-slate-100">
                {(data.site_coverage_split || []).map((seg) => {
                  const pct = Math.round((Number(seg.count) / totalAssetCoverage) * 100)
                  const meta = COVERAGE_META[seg.coverage_status] || { label: seg.coverage_status, color: 'bg-slate-400' }
                  return (
                    <div
                      key={seg.coverage_status}
                      className={meta.color}
                      style={{ width: `${pct}%` }}
                      title={`${meta.label}: ${seg.count} (${pct}%)`}
                    />
                  )
                })}
              </div>
              <div className="flex flex-wrap gap-2 text-[10px] text-slate-600">
                {(data.site_coverage_split || []).map((seg) => {
                  const meta = COVERAGE_META[seg.coverage_status] || {
                    label: formatStatusLabel(seg.coverage_status),
                    color: 'bg-slate-400',
                  }
                  return (
                    <span key={seg.coverage_status} className="inline-flex items-center gap-1">
                      <span className={`w-2 h-2 rounded-full ${meta.color}`} />
                      {meta.label}: <strong className="text-slate-900">{seg.count}</strong>
                    </span>
                  )
                })}
              </div>
            </div>

            {/* Dispatch SLA Chips */}
            <div className="pt-1 border-t border-slate-100">
              <div className="text-[11px] font-semibold text-slate-700 mb-1.5">Dispatch Pipeline States</div>
              <div className="flex flex-wrap gap-1.5">
                {(data.dispatch_sla_breakdown || []).map((d) => (
                  <span
                    key={d.status}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-medium ${
                      d.status === 'Delayed_Alert'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : d.status === 'Delivered' || d.status === 'FAT_Cleared'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    {formatStatusLabel(d.status)}: <strong>{d.count}</strong>
                  </span>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Row 4: Top Accounts + Capped Compact Sticky Watchlists (Responsive Table Pattern) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Top Accounts */}
        <Card className="lg:col-span-4 min-w-0 border-slate-200 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-blue-600" />
                Top Accounts by Volume
              </CardTitle>
              <CardDescription>Order book &amp; billed collections concentration</CardDescription>
            </div>
            <Link to="/masters/customers" className="text-xs text-blue-600 hover:underline flex items-center">
              Accounts <ArrowUpRight className="w-3.5 h-3.5 ml-0.5" />
            </Link>
          </CardHeader>
          <CardContent>
            <div
              tabIndex={0}
              role="region"
              aria-label="Top customer accounts table"
              className="max-h-72 overflow-auto [scrollbar-gutter:stable]"
            >
              <table className="w-full text-xs border-separate border-spacing-0">
                <thead className="sticky top-0 z-10 bg-slate-50">
                  <tr>
                    <th className="text-left font-semibold text-slate-600 py-2 px-2 border-b border-slate-200">
                      Customer
                    </th>
                    <th className="text-right font-semibold text-slate-600 py-2 px-2 border-b border-slate-200">
                      Orders
                    </th>
                    <th className="text-right font-semibold text-slate-600 py-2 px-2 border-b border-slate-200">
                      Order Value
                    </th>
                    <th className="text-right font-semibold text-slate-600 py-2 px-2 border-b border-slate-200">
                      AR Due
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(data.top_customers || []).map((cust) => (
                    <tr key={cust.customer_id} className="hover:bg-slate-50">
                      <td className="py-2 px-2 border-b border-slate-100 font-medium text-slate-900 max-w-[140px] truncate" title={cust.customer_name}>
                        {cust.customer_name}
                      </td>
                      <td className="py-2 px-2 border-b border-slate-100 text-right tabular-nums text-slate-600">
                        {cust.orders_count}
                      </td>
                      <td className="py-2 px-2 border-b border-slate-100 text-right tabular-nums font-semibold text-slate-900">
                        {formatCurrency(cust.order_value)}
                      </td>
                      <td className="py-2 px-2 border-b border-slate-100 text-right tabular-nums">
                        {cust.outstanding_value > 0 ? (
                          <span className="text-amber-700 font-semibold">{formatCurrency(cust.outstanding_value)}</span>
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 inline" />
                        )}
                      </td>
                    </tr>
                  ))}
                  {(!data.top_customers || data.top_customers.length === 0) && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-400">
                        No customer transactions yet
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* Critical Low Stock Watchlist (Capped Top 8!) */}
        <Card className="lg:col-span-4 min-w-0 border-slate-200 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="text-base font-semibold text-rose-700 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                Critical Low Stock (Top 8 of {kpis.low_stock_count})
              </CardTitle>
              <CardDescription>Highest reorder deficit SKUs requiring replenishment</CardDescription>
            </div>
            <Link to="/products" className="text-xs text-blue-600 hover:underline flex items-center shrink-0">
              View All <ArrowUpRight className="w-3.5 h-3.5 ml-0.5" />
            </Link>
          </CardHeader>
          <CardContent>
            {data.low_stock_items.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">All inventory stock levels are healthy.</p>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Critical low stock watchlist"
                className="max-h-72 overflow-auto [scrollbar-gutter:stable]"
              >
                <table className="w-full text-xs border-separate border-spacing-0">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr>
                      <th className="text-left font-semibold text-slate-600 py-2 px-2 border-b border-slate-200">
                        SKU / Product
                      </th>
                      <th className="text-right font-semibold text-slate-600 py-2 px-2 border-b border-slate-200">
                        Stock
                      </th>
                      <th className="text-right font-semibold text-slate-600 py-2 px-2 border-b border-slate-200">
                        Reorder
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.low_stock_items.map((item) => (
                      <tr key={item.id} className="hover:bg-rose-50/40">
                        <td className="py-2 px-2 border-b border-slate-100 max-w-[190px]">
                          <div className="font-mono text-[10.5px] text-slate-500">{item.sku}</div>
                          <div className="font-medium text-slate-900 truncate" title={item.name}>
                            {item.name}
                          </div>
                        </td>
                        <td className="py-2 px-2 border-b border-slate-100 text-right whitespace-nowrap">
                          <Badge variant="destructive" className="text-[10px]">
                            {item.stock_quantity} {item.unit || 'pcs'}
                          </Badge>
                        </td>
                        <td className="py-2 px-2 border-b border-slate-100 text-right text-slate-600 tabular-nums whitespace-nowrap">
                          {item.reorder_level} {item.unit || 'pcs'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Latest Authoritative Invoices & Orders Switcher */}
        <Card className="lg:col-span-4 min-w-0 border-slate-200 shadow-xs">
          <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
            <div>
              <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-1.5">
                <Package className="w-4 h-4 text-blue-600" />
                Latest Ledger Activity
              </CardTitle>
              <CardDescription>Recent finalized invoices &amp; sales orders</CardDescription>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setFeedTab('invoices')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                  feedTab === 'invoices' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                }`}
              >
                Invoices
              </button>
              <button
                type="button"
                onClick={() => setFeedTab('orders')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                  feedTab === 'orders' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
                }`}
              >
                Orders
              </button>
            </div>
          </CardHeader>
          <CardContent>
            <div
              tabIndex={0}
              role="region"
              aria-label="Latest invoices and sales orders"
              className="max-h-72 overflow-auto [scrollbar-gutter:stable]"
            >
              {feedTab === 'invoices' ? (
                <table className="w-full text-xs border-separate border-spacing-0">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr>
                      <th className="text-left font-semibold text-slate-600 py-2 px-2 border-b border-slate-200">
                        Invoice / Account
                      </th>
                      <th className="text-right font-semibold text-slate-600 py-2 px-2 border-b border-slate-200">
                        Amount
                      </th>
                      <th className="text-right font-semibold text-slate-600 py-2 px-2 border-b border-slate-200">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent_invoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-50">
                        <td className="py-2 px-2 border-b border-slate-100 max-w-[160px]">
                          <Link
                            to="/invoices"
                            className="font-mono text-[11px] font-semibold text-blue-600 hover:underline block"
                          >
                            {inv.invoice_number}
                          </Link>
                          <div className="text-[11px] text-slate-600 truncate">{inv.customer_name}</div>
                        </td>
                        <td className="py-2 px-2 border-b border-slate-100 text-right font-semibold tabular-nums whitespace-nowrap">
                          {formatCurrency(inv.total_amount)}
                        </td>
                        <td className="py-2 px-2 border-b border-slate-100 text-right">
                          <Badge variant={inv.status === 'paid' ? 'success' : 'warning'} className="text-[10px]">
                            {String(inv.status).toUpperCase()}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-xs border-separate border-spacing-0">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr>
                      <th className="text-left font-semibold text-slate-600 py-2 px-2 border-b border-slate-200">
                        Order # / Account
                      </th>
                      <th className="text-right font-semibold text-slate-600 py-2 px-2 border-b border-slate-200">
                        Total
                      </th>
                      <th className="text-right font-semibold text-slate-600 py-2 px-2 border-b border-slate-200">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.recent_orders || []).map((ord) => (
                      <tr key={ord.id} className="hover:bg-slate-50">
                        <td className="py-2 px-2 border-b border-slate-100 max-w-[160px]">
                          <Link
                            to="/orders"
                            className="font-mono text-[11px] font-semibold text-blue-600 hover:underline block"
                          >
                            {ord.order_number}
                          </Link>
                          <div className="text-[11px] text-slate-600 truncate">{ord.customer_name}</div>
                        </td>
                        <td className="py-2 px-2 border-b border-slate-100 text-right font-semibold tabular-nums whitespace-nowrap">
                          {formatCurrency(ord.grand_total)}
                        </td>
                        <td className="py-2 px-2 border-b border-slate-100 text-right">
                          <Badge
                            variant={
                              ord.status === 'approved' || ord.status === 'invoiced'
                                ? 'success'
                                : ord.status === 'rejected'
                                  ? 'destructive'
                                  : 'warning'
                            }
                            className="text-[10px]"
                          >
                            {formatStatusLabel(ord.status)}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
