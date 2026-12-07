import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react'
import { ss8Api } from '@/api/services'
import type { Ss8CockpitPanel } from '@/types'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/searchable-select'
import { formatCurrency } from '@/lib/utils'

interface CockpitRendererProps {
  roleType: 'owner' | 'coo'
  title: string
  subtitle: string
  branchOptions?: string[]
}

function formatHeadline(val: number, unitType: string) {
  if (unitType === 'currency') return formatCurrency(val)
  if (unitType === 'percent') return `${val}%`
  if (unitType === 'days') return `${val}d`
  return Number(val || 0).toLocaleString('en-IN')
}

function formatPanelValue(val: number, fmt?: string) {
  if (fmt === 'currency') return formatCurrency(val)
  if (fmt === 'percent') return `${val}%`
  return Number(val || 0).toLocaleString('en-IN')
}

const BUCKET_TONE: Record<string, string> = {
  emerald: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  sky: 'bg-sky-50 border-sky-200 text-sky-800',
  amber: 'bg-amber-50 border-amber-200 text-amber-800',
  orange: 'bg-orange-50 border-orange-200 text-orange-800',
  rose: 'bg-rose-50 border-rose-200 text-rose-800',
}

export function CockpitRenderer({ roleType, title, subtitle, branchOptions = [] }: CockpitRendererProps) {
  const [branch, setBranch] = useState('')

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['ss8-cockpit', roleType, branch],
    queryFn: () => ss8Api.getCockpit(roleType, branch ? { branch } : undefined),
    refetchInterval: 60000,
  })

  const activePanels: Ss8CockpitPanel[] = (data?.panels || []).filter((p) => p.is_active)

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-900 text-white rounded-xl p-4 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-400/30 font-mono text-[11px] uppercase">
              SS8 {roleType === 'owner' ? 'OW-01..11' : 'CO-01..06'}
            </span>
            <h2 className="text-lg font-bold tracking-tight">{title}</h2>
          </div>
          <p className="text-xs text-slate-300 mt-1">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="w-52 text-slate-900">
            <Select
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="h-8 text-xs bg-white"
              options={[
                { value: '', label: 'All India / Network' },
                ...branchOptions.map((b) => ({ value: b, label: b })),
              ]}
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
            className="h-8 text-xs bg-slate-800 text-slate-100 hover:bg-slate-700 border border-slate-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh Pulse
          </Button>
          <Link
            to="/reports"
            className="inline-flex items-center h-8 px-3 rounded-md text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 transition-colors"
          >
            35 Reports Engine
            <ArrowUpRight className="w-3.5 h-3.5 ml-1" />
          </Link>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: roleType === 'owner' ? 6 : 6 }).map((_, idx) => (
            <div key={idx} className="h-52 rounded-xl bg-slate-100 animate-pulse border border-slate-200" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {activePanels.map((panel) => {
            const span = panel.grid_position?.span || 4
            const colClass =
              span >= 12
                ? 'lg:col-span-12'
                : span >= 6
                  ? 'lg:col-span-6'
                  : 'lg:col-span-4'
            const isBreach = panel.payload?.status === 'breach'
            const drillUrl = panel.payload?.drill_url || panel.config?.drill || '/reports'

            return (
              <Card
                key={panel.layout_id}
                className={`${colClass} flex flex-col justify-between border-slate-200 hover:border-blue-300 transition-colors shadow-sm`}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 mb-1">
                        <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                          {panel.panel_code}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {panel.bound_metric_code}
                        </span>
                      </div>
                      <CardTitle className="text-sm font-semibold text-slate-900">{panel.panel_title}</CardTitle>
                    </div>

                    <Badge variant={isBreach ? 'destructive' : 'success'} className="shrink-0 text-[10px]">
                      {isBreach ? (
                        <span className="inline-flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" /> Alert
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> On Track
                        </span>
                      )}
                    </Badge>
                  </div>

                  <div className="mt-2 flex items-baseline justify-between gap-2">
                    <div className={`text-2xl font-bold ${isBreach ? 'text-rose-700' : 'text-slate-900'}`}>
                      {formatHeadline(panel.payload?.headline_value ?? 0, panel.payload?.unit_type || 'number')}
                    </div>
                    {panel.metric?.target_threshold !== null && panel.metric?.target_threshold !== undefined && (
                      <span className="text-[11px] text-slate-500">
                        Target: {panel.metric.alert_breach_direction === 'gt' ? '<=' : '>='}{' '}
                        {formatHeadline(Number(panel.metric.target_threshold), panel.metric.unit_type)}
                      </span>
                    )}
                  </div>

                  {panel.payload?.subtitle && (
                    <CardDescription className="text-xs text-slate-500 mt-1">
                      {panel.payload.subtitle}
                    </CardDescription>
                  )}
                </CardHeader>

                <CardContent className="pt-2 space-y-2.5 flex-1 flex flex-col justify-between">
                  {/* Aging / Bin Buckets */}
                  {panel.payload?.buckets && panel.payload.buckets.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {panel.payload.buckets.map((b) => (
                        <Link
                          key={b.label}
                          to={b.drill_url || drillUrl}
                          className={`rounded-lg border p-2 text-center hover:opacity-90 transition ${BUCKET_TONE[b.tone] || 'bg-slate-50 border-slate-200 text-slate-800'}`}
                        >
                          <div className="text-[10px] font-semibold uppercase tracking-wide">{b.label}</div>
                          <div className="text-xs font-bold mt-0.5">{formatCurrency(b.amount)}</div>
                          {typeof b.qty === 'number' && (
                            <div className="text-[10px] opacity-80">{b.qty} units</div>
                          )}
                        </Link>
                      ))}
                    </div>
                  )}

                  {/* Mini KPI Pills */}
                  {panel.payload?.kpis && panel.payload.kpis.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {panel.payload.kpis.map((k) => (
                        <div key={k.label} className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5">
                          <div className="text-[10px] text-slate-500 uppercase truncate">{k.label}</div>
                          <div className="text-xs font-bold text-slate-900 mt-0.5">{k.value}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Drillable Feed Rows */}
                  {panel.payload?.items && panel.payload.items.length > 0 && (
                    <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg overflow-hidden">
                      {panel.payload.items.map((item, idx) => (
                        <Link
                          key={idx}
                          to={item.drill_url || drillUrl}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-white hover:bg-blue-50/60 transition-colors text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-800 truncate">{item.title}</div>
                            {item.subtext && (
                              <div className="text-[11px] text-slate-500 truncate">{item.subtext}</div>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {item.badge && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                                {item.badge}
                              </span>
                            )}
                            <span className="font-semibold text-slate-900">
                              {formatPanelValue(item.value, item.value_format)}
                            </span>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}

                  {(!panel.payload?.items || panel.payload.items.length === 0) &&
                    (!panel.payload?.buckets || panel.payload.buckets.length === 0) &&
                    (!panel.payload?.kpis || panel.payload.kpis.length === 0) && (
                      <div className="rounded-lg bg-slate-50 border border-dashed border-slate-200 px-3 py-4 text-xs text-slate-500 flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-slate-400" />
                        <span>No active breach exceptions in current cycle.</span>
                      </div>
                    )}

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                    <span className="text-slate-400 flex items-center gap-1">
                      <ShieldAlert className="w-3 h-3" />
                      {panel.metric?.source_entity || 'SSOT'}
                    </span>
                    <Link
                      to={drillUrl}
                      className="font-semibold text-blue-600 hover:text-blue-800 inline-flex items-center gap-0.5"
                    >
                      Drill Through (SS-31)
                      <ArrowUpRight className="w-3 h-3" />
                    </Link>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
