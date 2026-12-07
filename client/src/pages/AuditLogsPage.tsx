import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  Activity,
  CheckCircle2,
  Download,
  Eye,
  FileWarning,
  MousePointerClick,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react'
import { auditLogApi, telemetryApi } from '@/api/services'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { PaginationControls } from '@/components/ui/pagination'
import { Select } from '@/components/ui/searchable-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { trackDownload } from '@/lib/telemetry'

type AuditTab = 'mutations' | 'api' | 'ui' | 'downloads'

export function AuditLogsPage() {
  const [tab, setTab] = useState<AuditTab>('mutations')
  const [search, setSearch] = useState('')
  const [methodFilter, setMethodFilter] = useState('ALL')
  const [statusBand, setStatusBand] = useState('')
  const [eventTypeFilter, setEventTypeFilter] = useState('ALL')
  const [downloadTypeFilter, setDownloadTypeFilter] = useState('ALL')
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)

  const { data: overview, refetch: refetchOverview } = useQuery({
    queryKey: ['telemetry-overview'],
    queryFn: telemetryApi.getOverview,
    refetchInterval: 15000,
  })

  const verifyChainMut = useMutation({
    mutationFn: telemetryApi.verifyAuditChain,
  })

  const mutationsQuery = useQuery({
    queryKey: ['audit-mutations', page, limit, search],
    queryFn: () => auditLogApi.getAll({ page, limit, search: search || undefined }),
    enabled: tab === 'mutations',
  })

  const apiLogsQuery = useQuery({
    queryKey: ['telemetry-api-logs', page, limit, methodFilter, statusBand, search],
    queryFn: () =>
      telemetryApi.getApiLogs({
        page,
        limit,
        method: methodFilter !== 'ALL' ? methodFilter : undefined,
        status_band: statusBand || undefined,
        search: search || undefined,
      }),
    enabled: tab === 'api',
  })

  const uiEventsQuery = useQuery({
    queryKey: ['telemetry-ui-events', page, limit, eventTypeFilter, search],
    queryFn: () =>
      telemetryApi.getUiEvents({
        page,
        limit,
        event_type: eventTypeFilter !== 'ALL' ? eventTypeFilter : undefined,
        search: search || undefined,
      }),
    enabled: tab === 'ui',
  })

  const downloadLogsQuery = useQuery({
    queryKey: ['telemetry-downloads', page, limit, downloadTypeFilter, search],
    queryFn: () =>
      telemetryApi.getDownloadLogs({
        page,
        limit,
        download_type: downloadTypeFilter !== 'ALL' ? downloadTypeFilter : undefined,
        search: search || undefined,
      }),
    enabled: tab === 'downloads',
  })

  const switchTab = (next: AuditTab) => {
    setTab(next)
    setPage(1)
    setSearch('')
  }

  const handleExportCurrentCsv = () => {
    const rows: Record<string, any>[] =
      tab === 'mutations'
        ? mutationsQuery.data?.data || []
        : tab === 'api'
          ? apiLogsQuery.data?.data || []
          : tab === 'ui'
            ? uiEventsQuery.data?.data || []
            : downloadLogsQuery.data?.data || []

    if (rows.length === 0) return
    const keys = Object.keys(rows[0])
    const csv = [
      keys.join(','),
      ...rows.map((r) =>
        keys.map((k) => `"${String(r[k] ?? '').replace(/"/g, '""')}"`).join(',')
      ),
    ].join('\n')

    const filename = `avo_${tab}_audit_${new Date().toISOString().slice(0, 10)}.csv`
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)

    trackDownload({
      source_screen: '/audit-logs',
      download_type: 'AUDIT_EXPORT',
      reference_code: tab.toUpperCase(),
      filename,
      file_format: 'CSV',
      row_or_byte_count: rows.length,
      filters: { search, tab },
    })
  }

  const chainResult = verifyChainMut.data

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="font-mono text-[10px] bg-slate-100">
              Module 26 SEC · Full-Stack Observability
            </Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-1">
            Audit Vault, API &amp; User Activity Monitor
          </h1>
          <p className="text-xs text-slate-500">
            SHA-256 hash-chained business mutations paired with every HTTP API call, screen view, click stream, and file download.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => verifyChainMut.mutate()}
            disabled={verifyChainMut.isPending}
            className="text-xs border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100"
          >
            <ShieldCheck className="w-3.5 h-3.5 mr-1.5" />
            {verifyChainMut.isPending ? 'Verifying SHA-256 Chain...' : 'Verify Audit Chain'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleExportCurrentCsv}
            className="text-xs"
          >
            <Download className="w-3.5 h-3.5 mr-1.5" />
            Export Current View CSV
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              refetchOverview()
              mutationsQuery.refetch()
              apiLogsQuery.refetch()
              uiEventsQuery.refetch()
              downloadLogsQuery.refetch()
            }}
            className="text-xs"
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            Refresh
          </Button>
        </div>
      </div>

      {chainResult && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
            chainResult.chain_intact
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {chainResult.chain_intact ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <FileWarning className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>
              <strong>{chainResult.chain_intact ? 'SHA-256 Merkle Chain VERIFIED:' : 'TAMPER ALERT:'}</strong>{' '}
              {chainResult.hash_chained_rows} hash-chained row(s) checked, {chainResult.broken_count} integrity break(s),{' '}
              {chainResult.legacy_pre_chain_rows} pre-upgrade row(s).
            </span>
          </div>
          <code className="font-mono text-[10px] bg-white/70 px-2 py-0.5 rounded border border-current/20">
            TIP: {chainResult.latest_hash.slice(0, 18)}...
          </code>
        </div>
      )}

      {/* Telemetry Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase">API Requests Recorded</CardTitle>
            <Terminal className="w-4 h-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{(overview?.api_calls_total || 0).toLocaleString('en-IN')}</div>
            <p className="text-[11px] text-slate-500 mt-1">
              Avg {overview?.avg_api_latency_ms || 0} ms · <span className="text-rose-600 font-semibold">{overview?.api_errors_4xx_5xx || 0}</span> 4xx/5xx
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase">Screen &amp; Click Stream</CardTitle>
            <MousePointerClick className="w-4 h-4 text-indigo-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{(overview?.ui_events_total || 0).toLocaleString('en-IN')}</div>
            <p className="text-[11px] text-slate-500 mt-1">
              {overview?.screen_views_total || 0} screen visits captured
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase">Monitored Downloads</CardTitle>
            <Download className="w-4 h-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{(overview?.downloads_total || 0).toLocaleString('en-IN')}</div>
            <p className="text-[11px] text-slate-500 mt-1">CSV exports, challans &amp; attachments</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-slate-500 uppercase">Hash-Chained Audits</CardTitle>
            <ShieldAlert className="w-4 h-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{(overview?.business_audit_total || 0).toLocaleString('en-IN')}</div>
            <p className="text-[11px] text-slate-500 mt-1">Immutable before/after diffs</p>
          </CardContent>
        </Card>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {[
          { id: 'mutations' as const, label: 'Business Mutations (SHA-256)', icon: ShieldCheck },
          { id: 'api' as const, label: 'All API Requests (GET..DELETE)', icon: Activity },
          { id: 'ui' as const, label: 'Screen Access & Clicks', icon: Eye },
          { id: 'downloads' as const, label: 'Download & Export Watchlist', icon: Download },
        ].map((t) => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => switchTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                active
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          )
        })}
      </div>

      {/* Filters & Active Stream Table */}
      <Card className="overflow-hidden">
        <CardHeader className="bg-slate-50/70 border-b border-slate-200 py-3 px-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-sm">
                {tab === 'mutations' && 'Immutable Business Mutation Ledger (audit_logs)'}
                {tab === 'api' && 'Global HTTP API Request & RBAC Response Log (api_access_logs)'}
                {tab === 'ui' && 'Frontend Route Access & Interactive Click Stream (ui_telemetry_events)'}
                {tab === 'downloads' && 'Data Exfiltration & File Download Audit (download_audit_logs)'}
              </CardTitle>
              <CardDescription className="text-xs">Showing up to 20 records per page.</CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-60">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <Input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    setPage(1)
                  }}
                  placeholder="Search user, path, action, file..."
                  className="pl-8 h-8 text-xs bg-white"
                />
              </div>

              {tab === 'api' && (
                <>
                  <div className="w-28">
                    <Select
                      value={methodFilter}
                      onChange={(e) => {
                        setMethodFilter(e.target.value)
                        setPage(1)
                      }}
                      className="h-8 text-xs bg-white"
                      options={[
                        { value: 'ALL', label: 'All Methods' },
                        { value: 'GET', label: 'GET' },
                        { value: 'POST', label: 'POST' },
                        { value: 'PUT', label: 'PUT' },
                        { value: 'DELETE', label: 'DELETE' },
                      ]}
                    />
                  </div>
                  <div className="w-36">
                    <Select
                      value={statusBand}
                      onChange={(e) => {
                        setStatusBand(e.target.value)
                        setPage(1)
                      }}
                      className="h-8 text-xs bg-white"
                      options={[
                        { value: '', label: 'All HTTP Statuses' },
                        { value: 'ok', label: '2xx / 3xx OK' },
                        { value: 'denied', label: '401 / 403 RBAC' },
                        { value: 'errors', label: 'All 4xx / 5xx' },
                      ]}
                    />
                  </div>
                </>
              )}

              {tab === 'ui' && (
                <div className="w-40">
                  <Select
                    value={eventTypeFilter}
                    onChange={(e) => {
                      setEventTypeFilter(e.target.value)
                      setPage(1)
                    }}
                    className="h-8 text-xs bg-white"
                    options={[
                      { value: 'ALL', label: 'All UI Events' },
                      { value: 'SCREEN_VIEW', label: 'Screen Views' },
                      { value: 'UI_CLICK', label: 'Button / Link Clicks' },
                      { value: 'SCREEN_EXIT', label: 'Screen Exit / Dwell' },
                    ]}
                  />
                </div>
              )}

              {tab === 'downloads' && (
                <div className="w-44">
                  <Select
                    value={downloadTypeFilter}
                    onChange={(e) => {
                      setDownloadTypeFilter(e.target.value)
                      setPage(1)
                    }}
                    className="h-8 text-xs bg-white"
                    options={[
                      { value: 'ALL', label: 'All Downloads' },
                      { value: 'CSV_EXPORT', label: 'CSV Exports' },
                      { value: 'CHALLAN_PRINT', label: 'Challan / PDF Print' },
                      { value: 'AUDIT_EXPORT', label: 'Audit Exports' },
                      { value: 'ANCHOR_DOWNLOAD', label: 'File Attachments' },
                    ]}
                  />
                </div>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {tab === 'mutations' && (
            <>
              <Table tableKey="audit_mutations_table">
                <TableHeader>
                  <TableRow>
                    <TableHead>ID</TableHead>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Action &amp; Entity</TableHead>
                    <TableHead>SHA-256 Hash</TableHead>
                    <TableHead>IP</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(mutationsQuery.data?.data || []).map((row: any) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-mono text-xs text-slate-500">#{row.id}</TableCell>
                      <TableCell className="text-xs text-slate-600 whitespace-nowrap">{row.created_at}</TableCell>
                      <TableCell>
                        <div className="font-medium text-slate-900 text-xs">{row.user_name}</div>
                        <div className="text-[11px] text-slate-500">{row.user_role}</div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="font-mono text-[10px] mr-1.5">{row.action}</Badge>
                        <span className="text-xs font-medium text-slate-800">
                          {row.entity_type} #{row.entity_id}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-[11px] text-slate-600">
                        {row.record_hash ? `${String(row.record_hash).slice(0, 14)}...` : 'Legacy pre-chain'}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-500">{row.ip_address}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <PaginationControls
                currentPage={mutationsQuery.data?.pagination?.page || 1}
                totalPages={mutationsQuery.data?.pagination?.total_pages || 1}
                totalItems={mutationsQuery.data?.pagination?.total || 0}
                limit={mutationsQuery.data?.pagination?.limit || limit}
                onPageChange={setPage}
                onLimitChange={(l) => {
                  setLimit(l)
                  setPage(1)
                }}
              />
            </>
          )}

          {tab === 'api' && (
            <>
              <Table tableKey="telemetry_api_table">
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Endpoint Path</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Latency</TableHead>
                    <TableHead>IP</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(apiLogsQuery.data?.data || []).map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="text-xs text-slate-600 whitespace-nowrap">{row.created_at}</TableCell>
                      <TableCell>
                        <div className="text-xs font-medium text-slate-900">{row.user_name || 'Anonymous'}</div>
                        <div className="text-[11px] text-slate-500">{row.user_role || '-'}</div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="font-mono text-[10px]">{row.method}</Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-800 max-w-xs truncate">{row.path}</TableCell>
                      <TableCell>
                        <Badge variant={row.http_status >= 400 ? 'destructive' : 'success'} className="font-mono text-[10px]">
                          {row.http_status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs">{Number(row.duration_ms).toFixed(1)} ms</TableCell>
                      <TableCell className="font-mono text-xs text-slate-500">{row.ip_address}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <PaginationControls
                currentPage={apiLogsQuery.data?.pagination?.page || 1}
                totalPages={apiLogsQuery.data?.pagination?.total_pages || 1}
                totalItems={apiLogsQuery.data?.pagination?.total || 0}
                limit={apiLogsQuery.data?.pagination?.limit || limit}
                onPageChange={setPage}
                onLimitChange={(l) => {
                  setLimit(l)
                  setPage(1)
                }}
              />
            </>
          )}

          {tab === 'ui' && (
            <>
              <Table tableKey="telemetry_ui_table">
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Event</TableHead>
                    <TableHead>Screen Route</TableHead>
                    <TableHead>Clicked Control / Label</TableHead>
                    <TableHead className="text-right">Dwell</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(uiEventsQuery.data?.data || []).map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="text-xs text-slate-600 whitespace-nowrap">{row.created_at}</TableCell>
                      <TableCell>
                        <div className="text-xs font-medium text-slate-900">{row.user_name}</div>
                        <div className="text-[11px] text-slate-500">{row.user_role}</div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={row.event_type === 'SCREEN_VIEW' ? 'default' : 'secondary'}
                          className="font-mono text-[10px]"
                        >
                          {row.event_type}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-blue-700">{row.route_path}</TableCell>
                      <TableCell className="text-xs text-slate-800 max-w-xs truncate">{row.element_label || '-'}</TableCell>
                      <TableCell className="text-right font-mono text-xs text-slate-600">
                        {row.dwell_ms ? `${(row.dwell_ms / 1000).toFixed(1)}s` : '-'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <PaginationControls
                currentPage={uiEventsQuery.data?.pagination?.page || 1}
                totalPages={uiEventsQuery.data?.pagination?.total_pages || 1}
                totalItems={uiEventsQuery.data?.pagination?.total || 0}
                limit={uiEventsQuery.data?.pagination?.limit || limit}
                onPageChange={setPage}
                onLimitChange={(l) => {
                  setLimit(l)
                  setPage(1)
                }}
              />
            </>
          )}

          {tab === 'downloads' && (
            <>
              <Table tableKey="telemetry_downloads_table">
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Filename</TableHead>
                    <TableHead>Source Screen</TableHead>
                    <TableHead className="text-right">Rows / Size</TableHead>
                    <TableHead>IP</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(downloadLogsQuery.data?.data || []).map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="text-xs text-slate-600 whitespace-nowrap">{row.created_at}</TableCell>
                      <TableCell>
                        <div className="text-xs font-medium text-slate-900">{row.user_name}</div>
                        <div className="text-[11px] text-slate-500">{row.user_role}</div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="warning" className="font-mono text-[10px]">{row.download_type}</Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs font-semibold text-slate-900">{row.filename}</TableCell>
                      <TableCell className="font-mono text-xs text-slate-600">{row.source_screen}</TableCell>
                      <TableCell className="text-right font-mono text-xs">{row.row_or_byte_count}</TableCell>
                      <TableCell className="font-mono text-xs text-slate-500">{row.ip_address}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <PaginationControls
                currentPage={downloadLogsQuery.data?.pagination?.page || 1}
                totalPages={downloadLogsQuery.data?.pagination?.total_pages || 1}
                totalItems={downloadLogsQuery.data?.pagination?.total || 0}
                limit={downloadLogsQuery.data?.pagination?.limit || limit}
                onPageChange={setPage}
                onLimitChange={(l) => {
                  setLimit(l)
                  setPage(1)
                }}
              />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
