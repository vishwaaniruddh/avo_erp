import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, CheckCircle2, Edit3, Plus, Settings2, Sliders, X } from 'lucide-react'
import { ss8Api } from '@/api/services'
import type { Ss8CockpitPanel, Ss8MetricItem } from '@/types'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/searchable-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatCurrency } from '@/lib/utils'

function formatValue(val: number, unitType: string) {
  if (unitType === 'currency') return formatCurrency(val)
  if (unitType === 'percent') return `${val}%`
  if (unitType === 'days') return `${val} days`
  return Number(val || 0).toLocaleString('en-IN')
}

export function MetricCataloguePanel({ mode = 'catalogue' }: { mode?: 'catalogue' | 'config' }) {
  const queryClient = useQueryClient()
  const [editingMetric, setEditingMetric] = useState<Partial<Ss8MetricItem> | null>(null)
  const [configRole, setConfigRole] = useState<'owner' | 'coo'>('owner')
  const [editingPanel, setEditingPanel] = useState<Ss8CockpitPanel | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const { data: metricsData, isLoading: loadingMetrics } = useQuery({
    queryKey: ['ss8-metrics'],
    queryFn: () => ss8Api.getMetrics(),
  })

  const { data: cockpitData, isLoading: loadingCockpit } = useQuery({
    queryKey: ['ss8-cockpit-config', configRole],
    queryFn: () => ss8Api.getCockpit(configRole),
    enabled: mode === 'config',
  })

  const saveMetricMut = useMutation({
    mutationFn: (payload: Partial<Ss8MetricItem>) => ss8Api.upsertMetric(payload),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Single Source of Truth metric updated across all Cockpits & Reports.' })
      setEditingMetric(null)
      queryClient.invalidateQueries({ queryKey: ['ss8-metrics'] })
      queryClient.invalidateQueries({ queryKey: ['ss8-cockpit'] })
    },
    onError: (e: any) => {
      setFeedback({ type: 'err', text: e?.response?.data?.message || 'Failed to save metric definition.' })
    },
  })

  const savePanelMut = useMutation({
    mutationFn: (panel: Ss8CockpitPanel) =>
      ss8Api.saveLayoutPanel(panel.layout_id, {
        panel_title: panel.panel_title,
        widget_type: panel.widget_type,
        bound_metric_code: panel.bound_metric_code,
        role_type: panel.role_type,
        panel_code: panel.panel_code,
        grid_position: panel.grid_position,
        config: panel.config,
        refresh_interval_sec: panel.refresh_interval_sec,
        is_active: panel.is_active,
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Cockpit panel layout saved (SS-32 zero-code rule active).' })
      setEditingPanel(null)
      queryClient.invalidateQueries({ queryKey: ['ss8-cockpit-config'] })
      queryClient.invalidateQueries({ queryKey: ['ss8-cockpit'] })
    },
    onError: (e: any) => {
      setFeedback({ type: 'err', text: e?.response?.data?.message || 'Failed to update panel layout.' })
    },
  })

  const metrics = metricsData?.metrics || []
  const panels = cockpitData?.panels || []

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-lg text-xs font-medium flex items-center justify-between border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button onClick={() => setFeedback(null)} className="ml-3 opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {mode === 'catalogue' ? (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Sliders className="w-4 h-4 text-blue-600" />
                Pillar I: Single Source of Truth Metric Catalogue (SS-28)
              </CardTitle>
              <CardDescription>
                Authoritative SQL formulas evaluated identically across Owner Cockpit, COO Cockpit, Reports & WhatsApp Digests.
              </CardDescription>
            </div>
            <Button
              size="sm"
              onClick={() =>
                setEditingMetric({
                  metric_code: '',
                  display_name: '',
                  source_entity: 'TICKET, ORDER',
                  formula_sql: '',
                  temporal_grain: 'Daily',
                  unit_type: 'number',
                  peer_comparator: 'Company Avg',
                  target_threshold: 0,
                  alert_breach_direction: 'gt',
                  drill_route: '/reports',
                  description: '',
                })
              }
            >
              <Plus className="w-3.5 h-3.5 mr-1" />
              Register KPI Metric
            </Button>
          </CardHeader>
          <CardContent>
            {loadingMetrics ? (
              <div className="py-12 text-center text-sm text-slate-500">Evaluating SSOT metrics...</div>
            ) : (
              <Table tableKey="ss8_metric_catalogue">
                <TableHeader>
                  <TableRow>
                    <TableHead>Metric Code</TableHead>
                    <TableHead>Display Name & Source</TableHead>
                    <TableHead>Live Value</TableHead>
                    <TableHead>Target Threshold</TableHead>
                    <TableHead>Formula & Comparator</TableHead>
                    <TableHead>Drill Target</TableHead>
                    <TableHead className="text-right">Configure</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {metrics.map((m) => (
                    <TableRow key={m.metric_code}>
                      <TableCell className="font-mono text-xs font-semibold text-blue-700">
                        {m.metric_code}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium text-slate-900">{m.display_name}</div>
                        <div className="text-[11px] text-slate-500">
                          {m.source_entity} · {m.temporal_grain}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-900">{formatValue(m.value, m.unit_type)}</span>
                          <Badge variant={m.status === 'breach' ? 'destructive' : 'success'} className="text-[10px]">
                            {m.status === 'breach' ? 'BREACH' : 'OK'}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-slate-700">
                        {m.target_threshold !== null && m.target_threshold !== undefined
                          ? `${m.alert_breach_direction === 'gt' ? '<=' : '>='} ${formatValue(
                              Number(m.target_threshold),
                              m.unit_type
                            )}`
                          : 'Info'}
                      </TableCell>
                      <TableCell className="max-w-xs">
                        <code className="block truncate text-[11px] bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">
                          {m.formula_sql}
                        </code>
                        <span className="text-[10px] text-slate-500">{m.peer_comparator || 'Benchmark'}</span>
                      </TableCell>
                      <TableCell>
                        <Link
                          to={m.drill_route || '/reports'}
                          className="text-xs font-medium text-blue-600 hover:underline inline-flex items-center gap-0.5"
                        >
                          Open <ArrowUpRight className="w-3 h-3" />
                        </Link>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" onClick={() => setEditingMetric(m)} className="h-7 text-xs">
                          <Edit3 className="w-3 h-3 mr-1" />
                          Tune
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-blue-600" />
                Zero-Code Cockpit Layout Configurator (SS-29 / SS-32)
              </CardTitle>
              <CardDescription>
                Bind catalogued metrics, rename cockpit panels, adjust grid spans, or toggle visibility without writing code.
              </CardDescription>
            </div>
            <div className="w-56">
              <Select
                value={configRole}
                onChange={(e) => setConfigRole(e.target.value as 'owner' | 'coo')}
                options={[
                  { value: 'owner', label: 'Owner Cockpit (OW-01..11)' },
                  { value: 'coo', label: 'COO Cockpit (CO-01..06)' },
                ]}
              />
            </div>
          </CardHeader>
          <CardContent>
            {loadingCockpit ? (
              <div className="py-10 text-center text-sm text-slate-500">Loading layout registry...</div>
            ) : (
              <Table tableKey="ss8_cockpit_config">
                <TableHeader>
                  <TableRow>
                    <TableHead>Panel Code</TableHead>
                    <TableHead>Panel Title</TableHead>
                    <TableHead>Widget Type</TableHead>
                    <TableHead>Bound Metric (SS-28)</TableHead>
                    <TableHead>Grid Span</TableHead>
                    <TableHead>Visibility</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {panels.map((p) => (
                    <TableRow key={p.layout_id}>
                      <TableCell className="font-mono text-xs font-semibold">{p.panel_code}</TableCell>
                      <TableCell className="font-medium text-slate-900">{p.panel_title}</TableCell>
                      <TableCell className="font-mono text-xs text-slate-600">{p.widget_type}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="font-mono text-[11px]">
                          {p.bound_metric_code}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">
                        {p.grid_position?.span || 4} / 12 cols
                      </TableCell>
                      <TableCell>
                        <Badge variant={p.is_active ? 'success' : 'secondary'}>
                          {p.is_active ? 'Active' : 'Hidden'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right space-x-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() =>
                            savePanelMut.mutate({ ...p, is_active: !p.is_active })
                          }
                        >
                          {p.is_active ? 'Hide' : 'Show'}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 text-xs"
                          onClick={() => setEditingPanel(p)}
                        >
                          <Edit3 className="w-3 h-3 mr-1" /> Edit
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {/* Modal: Upsert SS-28 Metric */}
      {editingMetric && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-sm font-bold text-slate-900">
                {editingMetric.metric_code ? `Tune Metric: ${editingMetric.metric_code}` : 'Register SSOT Metric (SS-28)'}
              </h3>
              <button onClick={() => setEditingMetric(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <Label>Metric Code *</Label>
                <Input
                  value={editingMetric.metric_code || ''}
                  onChange={(e) => setEditingMetric({ ...editingMetric, metric_code: e.target.value })}
                  placeholder="e.g. COST_PER_CALL"
                />
              </div>
              <div>
                <Label>Display Name *</Label>
                <Input
                  value={editingMetric.display_name || ''}
                  onChange={(e) => setEditingMetric({ ...editingMetric, display_name: e.target.value })}
                />
              </div>
              <div>
                <Label>Unit Format</Label>
                <Select
                  value={editingMetric.unit_type || 'number'}
                  onChange={(e) => setEditingMetric({ ...editingMetric, unit_type: e.target.value })}
                  options={[
                    { value: 'currency', label: 'Currency (INR)' },
                    { value: 'percent', label: 'Percentage (%)' },
                    { value: 'days', label: 'Days (Ageing)' },
                    { value: 'number', label: 'Count / Number' },
                  ]}
                />
              </div>
              <div>
                <Label>Alert Threshold Value</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={editingMetric.target_threshold ?? ''}
                  onChange={(e) =>
                    setEditingMetric({
                      ...editingMetric,
                      target_threshold: e.target.value === '' ? null : Number(e.target.value),
                    })
                  }
                />
              </div>
              <div>
                <Label>Breach Condition</Label>
                <Select
                  value={editingMetric.alert_breach_direction || 'gt'}
                  onChange={(e) => setEditingMetric({ ...editingMetric, alert_breach_direction: e.target.value })}
                  options={[
                    { value: 'gt', label: 'Alert when Value > Threshold' },
                    { value: 'lt', label: 'Alert when Value < Threshold' },
                  ]}
                />
              </div>
              <div>
                <Label>Drill-Through Route (SS-31)</Label>
                <Input
                  value={editingMetric.drill_route || ''}
                  onChange={(e) => setEditingMetric({ ...editingMetric, drill_route: e.target.value })}
                  placeholder="/reports?code=..."
                />
              </div>
              <div className="sm:col-span-2">
                <Label>SQL Formula Definition *</Label>
                <Input
                  value={editingMetric.formula_sql || ''}
                  onChange={(e) => setEditingMetric({ ...editingMetric, formula_sql: e.target.value })}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="outline" size="sm" onClick={() => setEditingMetric(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={saveMetricMut.isPending}
                onClick={() => saveMetricMut.mutate(editingMetric)}
              >
                <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                Save SSOT Formula
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit Panel Layout */}
      {editingPanel && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-sm font-bold text-slate-900">
                Configure Panel {editingPanel.panel_code} ({editingPanel.role_type})
              </h3>
              <button onClick={() => setEditingPanel(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <Label>Panel Title</Label>
                <Input
                  value={editingPanel.panel_title}
                  onChange={(e) => setEditingPanel({ ...editingPanel, panel_title: e.target.value })}
                />
              </div>
              <div>
                <Label>Bound SSOT Metric (SS-28)</Label>
                <Select
                  value={editingPanel.bound_metric_code}
                  onChange={(e) => setEditingPanel({ ...editingPanel, bound_metric_code: e.target.value })}
                  options={metrics.map((m) => ({
                    value: m.metric_code,
                    label: `${m.metric_code} — ${m.display_name}`,
                  }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Grid Column Span</Label>
                  <Select
                    value={String(editingPanel.grid_position?.span || 4)}
                    onChange={(e) =>
                      setEditingPanel({
                        ...editingPanel,
                        grid_position: { ...editingPanel.grid_position, span: Number(e.target.value) },
                      })
                    }
                    options={[
                      { value: '4', label: '1/3 Width (4 cols)' },
                      { value: '6', label: '1/2 Width (6 cols)' },
                      { value: '12', label: 'Full Width (12 cols)' },
                    ]}
                  />
                </div>
                <div>
                  <Label>Auto-Refresh (sec)</Label>
                  <Input
                    type="number"
                    min={30}
                    value={editingPanel.refresh_interval_sec}
                    onChange={(e) =>
                      setEditingPanel({ ...editingPanel, refresh_interval_sec: Number(e.target.value) || 300 })
                    }
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="outline" size="sm" onClick={() => setEditingPanel(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={savePanelMut.isPending}
                onClick={() => savePanelMut.mutate(editingPanel)}
              >
                Save Panel Config
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
