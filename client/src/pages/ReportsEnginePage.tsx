import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  BookmarkPlus,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Mail,
  MessageSquareText,
  RefreshCw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react'
import { ss8Api } from '@/api/services'
import type { Ss8ReportSavedView } from '@/types'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/searchable-select'
import { PaginationControls } from '@/components/ui/pagination'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatCurrency, formatDate } from '@/lib/utils'

function renderCellValue(val: any, format: string) {
  if (val === null || val === undefined || val === '') return <span className="text-slate-400">-</span>
  if (format === 'currency') return <span className="font-semibold text-slate-900">{formatCurrency(Number(val))}</span>
  if (format === 'percent') return <span className="font-mono font-semibold text-slate-800">{Number(val).toFixed(2)}%</span>
  if (format === 'number') return <span className="font-mono text-slate-900">{Number(val).toLocaleString('en-IN')}</span>
  if (format === 'date') return <span className="text-xs text-slate-600 whitespace-nowrap">{formatDate(String(val))}</span>
  if (format === 'datetime') return <span className="text-xs text-slate-600 whitespace-nowrap">{String(val).slice(0, 16).replace('T', ' ')}</span>
  if (format === 'badge') {
    const str = String(val)
    const lower = str.toLowerCase()
    const variant =
      lower.includes('hold') || lower.includes('fail') || lower.includes('reject') || lower.includes('breach') || lower.includes('overdue') || lower.includes('120+') || lower.includes('bottom') || lower.includes('understaffed')
        ? 'destructive'
        : lower.includes('approved') || lower.includes('signed') || lower.includes('paid') || lower.includes('pass') || lower.includes('top') || lower.includes('good') || lower.includes('balanced') || lower.includes('delivered')
          ? 'success'
          : lower.includes('pending') || lower.includes('high') || lower.includes('repair')
            ? 'warning'
            : 'secondary'
    return <Badge variant={variant} className="text-[11px] whitespace-nowrap">{str}</Badge>
  }
  return <span className="text-xs text-slate-800">{String(val)}</span>
}

export function ReportsEnginePage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()

  const initialCode = searchParams.get('code') || 'RPT_COMM_PAY_AGING'
  const [activeBaseQuery, setActiveBaseQuery] = useState<string>('ALL')
  const [selectedCode, setSelectedCode] = useState<string>(initialCode)
  const [selectedViewId, setSelectedViewId] = useState<string>('')
  const [search, setSearch] = useState('')
  const [branch, setBranch] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)

  const [showSaveViewModal, setShowSaveViewModal] = useState(false)
  const [showBriefingModal, setShowBriefingModal] = useState(false)
  const [newViewName, setNewViewName] = useState('')
  const [newViewCron, setNewViewCron] = useState('0 8 * * 1-6')
  const [newViewChannel, setNewViewChannel] = useState('email')
  const [newViewRecipients, setNewViewRecipients] = useState('')
  const [briefingRecipients, setBriefingRecipients] = useState('Service Head & Management Group')
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  useEffect(() => {
    const codeParam = searchParams.get('code')
    if (codeParam && codeParam !== selectedCode) {
      setSelectedCode(codeParam)
      setSelectedViewId('')
      setPage(1)
    }
  }, [searchParams])

  const { data: viewsCatalog } = useQuery({
    queryKey: ['ss8-report-views'],
    queryFn: () => ss8Api.listReportViews(),
  })

  const views: Ss8ReportSavedView[] = viewsCatalog?.views || []
  const baseQueries = viewsCatalog?.base_queries || []
  const stateOptions = viewsCatalog?.filter_options?.states || []

  const filteredViews = views.filter((v) =>
    activeBaseQuery === 'ALL' ? true : v.base_query_id === activeBaseQuery
  )

  const activeViewObj =
    views.find((v) => (selectedViewId ? v.view_id === selectedViewId : v.report_code === selectedCode)) ||
    views[0]

  const { data: reportResult, isLoading, isFetching, refetch } = useQuery({
    queryKey: [
      'ss8-report-run',
      selectedViewId || selectedCode,
      search,
      branch,
      dateFrom,
      dateTo,
      page,
      limit,
    ],
    queryFn: () =>
      ss8Api.runReport({
        view_id: selectedViewId || undefined,
        code: !selectedViewId ? selectedCode : undefined,
        search: search || undefined,
        branch: branch || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        page,
        limit,
      }),
  })

  const { data: briefingData, refetch: refetchBriefing } = useQuery({
    queryKey: ['ss8-whatsapp-briefing', branch],
    queryFn: () => ss8Api.getWhatsAppBriefing(branch ? { branch } : undefined),
    enabled: showBriefingModal,
  })

  const { data: dispatchLogs, refetch: refetchLogs } = useQuery({
    queryKey: ['ss8-dispatch-logs'],
    queryFn: () => ss8Api.getDispatchLogs(15),
    enabled: showBriefingModal,
  })

  const saveViewMut = useMutation({
    mutationFn: () =>
      ss8Api.saveReportView({
        view_name: newViewName,
        description: `Custom view of ${activeViewObj?.view_name || selectedCode}`,
        report_code: activeViewObj?.report_code || selectedCode,
        base_query_id: activeViewObj?.base_query_id || 'BQ_COMMERCIAL_ORDERS',
        filter_criteria: {
          ...(activeViewObj?.filter_criteria || {}),
          search,
          branch,
          date_from: dateFrom,
          date_to: dateTo,
        },
        export_schedule_cron: newViewCron,
        notification_channel: newViewChannel,
        recipients: newViewRecipients
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      }),
    onSuccess: (saved) => {
      setFeedback({ type: 'ok', text: `Saved custom view "${saved.view_name}" (${saved.notification_channel}).` })
      setShowSaveViewModal(false)
      setNewViewName('')
      setSelectedViewId(saved.view_id)
      queryClient.invalidateQueries({ queryKey: ['ss8-report-views'] })
    },
    onError: (e: any) => {
      setFeedback({ type: 'err', text: e?.response?.data?.message || 'Failed to save custom view.' })
    },
  })

  const deleteViewMut = useMutation({
    mutationFn: (viewId: string) => ss8Api.deleteReportView(viewId),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Custom view deleted.' })
      setSelectedViewId('')
      queryClient.invalidateQueries({ queryKey: ['ss8-report-views'] })
    },
  })

  const dispatchReportMut = useMutation({
    mutationFn: () =>
      ss8Api.dispatchReport({
        view_id: activeViewObj?.view_id,
        report_code: activeViewObj?.report_code || selectedCode,
        channel: 'email',
        recipients: newViewRecipients || 'executive-digest@avo_erp.local',
      }),
    onSuccess: (res) => {
      setFeedback({
        type: 'ok',
        text: `RP-01 Snapshot logged (${res.row_count} rows · Status: ${res.status}).`,
      })
      queryClient.invalidateQueries({ queryKey: ['ss8-dispatch-logs'] })
    },
  })

  const sendBriefingMut = useMutation({
    mutationFn: () => ss8Api.sendWhatsAppBriefing({ branch: branch || undefined, recipients: briefingRecipients }),
    onSuccess: (res) => {
      setFeedback({
        type: 'ok',
        text: `RP-02 WhatsApp Morning Briefing logged to Dispatch Outbox (#${res.dispatch_id}).`,
      })
      refetchLogs()
    },
  })

  const handleDownloadCsv = async () => {
    const csvRes = await ss8Api.runReport({
      view_id: selectedViewId || undefined,
      code: !selectedViewId ? selectedCode : undefined,
      search: search || undefined,
      branch: branch || undefined,
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined,
      export: 'csv',
    })
    const blob = new Blob([csvRes.csv_content || ''], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = csvRes.filename || `${selectedCode.toLowerCase()}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const handleSelectView = (view: Ss8ReportSavedView) => {
    setSelectedCode(view.report_code)
    setSelectedViewId(view.is_system_default ? '' : view.view_id)
    setPage(1)
    setSearchParams({ code: view.report_code })
  }

  const columns = reportResult?.columns || []
  const rows = reportResult?.rows || []
  const summaryEntries = Object.entries(reportResult?.summary || {})
  const pagination = reportResult?.pagination || { page: 1, limit: 20, total: 0, total_pages: 1 }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Link
              to="/dashboard?tab=owner"
              className="text-xs font-medium text-slate-500 hover:text-slate-900 inline-flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Cockpits
            </Link>
            <span className="text-slate-300">|</span>
            <Badge variant="outline" className="font-mono text-[10px] bg-slate-100">
              Pillar II · SS-30 / RP-01 / RP-02
            </Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-1">
            35 Reports Engine & Executive Briefings
          </h1>
          <p className="text-xs text-slate-500">
            4 Polymorphic Base Queries powering all 35 operational, commercial, inventory & solar EPC analytics reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setShowBriefingModal(true)
              setTimeout(() => {
                refetchBriefing()
                refetchLogs()
              }, 50)
            }}
            className="text-xs border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100"
          >
            <MessageSquareText className="w-3.5 h-3.5 mr-1.5" />
            08:30 AM WhatsApp Briefing (RP-02)
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setNewViewName(`${activeViewObj?.view_name || selectedCode} — Custom`)
              setShowSaveViewModal(true)
            }}
            className="text-xs"
          >
            <BookmarkPlus className="w-3.5 h-3.5 mr-1.5" />
            Save View / Schedule (SS-32)
          </Button>
          <Button
            size="sm"
            onClick={handleDownloadCsv}
            className="text-xs bg-slate-900 hover:bg-slate-800 text-white"
          >
            <Download className="w-3.5 h-3.5 mr-1.5" />
            Export CSV
          </Button>
        </div>
      </div>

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

      {/* 4 Base Query Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        <button
          type="button"
          onClick={() => setActiveBaseQuery('ALL')}
          className={`text-left p-3 rounded-xl border transition-all ${
            activeBaseQuery === 'ALL'
              ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
              : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
          }`}
        >
          <div className="text-[10px] font-mono uppercase opacity-75">ALL TEMPLATES</div>
          <div className="text-xs font-bold mt-0.5">All {views.length} Reports</div>
        </button>

        {baseQueries.map((bq) => (
          <button
            key={bq.id}
            type="button"
            onClick={() => {
              setActiveBaseQuery(bq.id)
              const first = views.find((v) => v.base_query_id === bq.id)
              if (first) handleSelectView(first)
            }}
            className={`text-left p-3 rounded-xl border transition-all ${
              activeBaseQuery === bq.id
                ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase opacity-75">{bq.id.replace('BQ_', '')}</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${activeBaseQuery === bq.id ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-700'}`}>
                {bq.count}
              </span>
            </div>
            <div className="text-xs font-bold mt-0.5 truncate">{bq.label}</div>
          </button>
        ))}
      </div>

      {/* Report Selector & Live Filter Toolbar */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4 min-w-0">
              <Label className="text-[11px] uppercase text-slate-500 mb-1 block">
                Select Report ({filteredViews.length} available)
              </Label>
              <Select
                className="w-full max-w-full"
                value={selectedViewId || activeViewObj?.view_id || ''}
                onChange={(e) => {
                  const chosen = views.find((v) => v.view_id === e.target.value)
                  if (chosen) handleSelectView(chosen)
                }}
                options={filteredViews.map((v) => ({
                  value: v.view_id,
                  label: `${v.view_name} (${v.report_code})${v.is_system_default ? '' : ' ★'}`,
                }))}
              />
            </div>

            <div className="md:col-span-3 min-w-0">
              <Label className="text-[11px] uppercase text-slate-500 mb-1 block">Search Keyword</Label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <Input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    setPage(1)
                  }}
                  placeholder="Invoice, Customer, SKU, LR..."
                  className="pl-8 h-9 text-xs"
                />
              </div>
            </div>

            <div className="md:col-span-2 min-w-0">
              <Label className="text-[11px] uppercase text-slate-500 mb-1 block">Branch / State</Label>
              <Select
                className="w-full max-w-full"
                value={branch}
                onChange={(e) => {
                  setBranch(e.target.value)
                  setPage(1)
                }}
                options={[
                  { value: '', label: 'All Branches / States' },
                  ...stateOptions.map((s) => ({ value: s, label: s })),
                ]}
              />
            </div>

            <div className="md:col-span-3 min-w-0 flex items-end gap-2">
              <div className="flex-1 min-w-0">
                <Label className="text-[11px] uppercase text-slate-500 mb-1 block">From Date</Label>
                <Input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value)
                    setPage(1)
                  }}
                  className="h-9 text-xs"
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearch('')
                  setBranch('')
                  setDateFrom('')
                  setDateTo('')
                  setPage(1)
                }}
                className="h-9 text-xs"
              >
                Reset
              </Button>
              <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching} className="h-9">
                <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
              </Button>
            </div>
          </div>

          {/* Quick-Pick Pill Ribbon for Custom Views & Current Base Query */}
          <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
            {filteredViews.slice(0, 12).map((v) => {
              const active = activeViewObj?.view_id === v.view_id
              return (
                <div key={v.view_id} className="inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => handleSelectView(v)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors border ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {v.view_name}
                  </button>
                  {!v.is_system_default && (
                    <button
                      type="button"
                      onClick={() => deleteViewMut.mutate(v.view_id)}
                      className="ml-0.5 p-1 text-rose-500 hover:text-rose-700"
                      title="Delete custom saved view"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      {/* Active Report Output Card */}
      <Card className="overflow-hidden border-slate-200">
        <CardHeader className="bg-slate-50/70 border-b border-slate-200 py-3 px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-blue-600" />
              <CardTitle className="text-base">{reportResult?.title || activeViewObj?.view_name || 'Report Output'}</CardTitle>
              <Badge variant="outline" className="font-mono text-[10px]">
                {reportResult?.report_code || selectedCode}
              </Badge>
            </div>
            <CardDescription className="text-xs mt-0.5">
              {reportResult?.description || activeViewObj?.description}
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {summaryEntries.map(([k, v]) => (
              <div key={k} className="px-2.5 py-1 rounded-md bg-white border border-slate-200 text-xs">
                <span className="text-slate-500 mr-1.5">{k}:</span>
                <span className="font-bold text-slate-900">
                  {typeof v === 'number' && k.toLowerCase().match(/amount|value|outstanding|risk|deployed|salvage/)
                    ? formatCurrency(v)
                    : Number(v).toLocaleString('en-IN')}
                </span>
              </div>
            ))}
            <Button
              size="sm"
              variant="outline"
              disabled={dispatchReportMut.isPending}
              onClick={() => dispatchReportMut.mutate()}
              className="h-8 text-xs"
            >
              <Mail className="w-3.5 h-3.5 mr-1" />
              Log Email Digest
            </Button>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {isLoading ? (
            <div className="py-16 text-center text-sm text-slate-500">Executing Polymorphic Base Query...</div>
          ) : (
            <>
              <Table tableKey={`ss8_report_${reportResult?.base_query_id || 'grid'}`}>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">#</TableHead>
                    {columns.map((col) => (
                      <TableHead
                        key={col.key}
                        className={col.align === 'right' ? 'text-right' : ''}
                      >
                        {col.label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={columns.length + 1} className="text-center py-10 text-slate-500">
                        No records matched your current filter criteria.
                      </TableCell>
                    </TableRow>
                  ) : (
                    rows.map((r, idx) => (
                      <TableRow key={idx}>
                        <TableCell className="font-mono text-[11px] text-slate-400">
                          {(pagination.page - 1) * pagination.limit + idx + 1}
                        </TableCell>
                        {columns.map((col) => (
                          <TableCell
                            key={col.key}
                            className={col.align === 'right' ? 'text-right' : ''}
                          >
                            {renderCellValue(r[col.key], col.format)}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>

              <PaginationControls
                currentPage={pagination.page}
                totalPages={pagination.total_pages}
                totalItems={pagination.total}
                limit={pagination.limit}
                onPageChange={(p) => setPage(p)}
                onLimitChange={(l) => {
                  setLimit(l)
                  setPage(1)
                }}
              />
            </>
          )}
        </CardContent>
      </Card>

      {/* Modal: Save Custom View & RP-01 Schedule */}
      {showSaveViewModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-sm font-bold text-slate-900">Save Custom View & Schedule (SS-32 / RP-01)</h3>
              <button onClick={() => setShowSaveViewModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <Label>Saved View Title *</Label>
                <Input value={newViewName} onChange={(e) => setNewViewName(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Notification Channel</Label>
                  <Select
                    value={newViewChannel}
                    onChange={(e) => setNewViewChannel(e.target.value)}
                    options={[
                      { value: 'email', label: 'SMTP Email Attachment' },
                      { value: 'whatsapp', label: 'WhatsApp Summary' },
                      { value: 'both', label: 'Email + WhatsApp' },
                      { value: 'none', label: 'Bookmark Only (No Cron)' },
                    ]}
                  />
                </div>
                <div>
                  <Label>Cron Expression</Label>
                  <Input value={newViewCron} onChange={(e) => setNewViewCron(e.target.value)} placeholder="0 8 * * 1-6" />
                </div>
              </div>
              <div>
                <Label>Recipients (Comma-separated emails / groups)</Label>
                <Input
                  value={newViewRecipients}
                  onChange={(e) => setNewViewRecipients(e.target.value)}
                  placeholder="director@avo.in, cfo@avo.in"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="outline" size="sm" onClick={() => setShowSaveViewModal(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={saveViewMut.isPending || !newViewName.trim()}
                onClick={() => saveViewMut.mutate()}
              >
                <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Save View
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Daily 08:30 AM WhatsApp Morning Briefing (RP-02) & Dispatch Outbox */}
      {showBriefingModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <MessageSquareText className="w-4 h-4 text-emerald-600" />
                  Daily 08:30 AM WhatsApp Operations Briefing (RP-02)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Evaluated from Single-Source-of-Truth metrics; logged cleanly into report_dispatch_logs.
                </p>
              </div>
              <button onClick={() => setShowBriefingModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-3">
                <Label className="text-xs">Live Formatted Message Preview</Label>
                <pre className="whitespace-pre-wrap rounded-xl bg-emerald-950 text-emerald-100 p-3.5 text-xs font-mono leading-relaxed border border-emerald-800 shadow-inner">
                  {briefingData?.message_text || 'Loading live morning briefing...'}
                </pre>

                <div className="flex gap-2 items-end">
                  <div className="flex-1">
                    <Label className="text-xs">Recipient Group</Label>
                    <Input
                      value={briefingRecipients}
                      onChange={(e) => setBriefingRecipients(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <Button
                    size="sm"
                    onClick={() => sendBriefingMut.mutate()}
                    disabled={sendBriefingMut.isPending}
                    className="h-8 text-xs bg-emerald-700 hover:bg-emerald-800 text-white"
                  >
                    <Send className="w-3.5 h-3.5 mr-1" />
                    Log Briefing Dispatch
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-xs">Recent Dispatch Audit Trail (RP-01 / RP-02)</Label>
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {(dispatchLogs || []).length === 0 ? (
                    <div className="p-4 text-xs text-slate-400 text-center">No dispatch logs yet.</div>
                  ) : (
                    (dispatchLogs || []).map((log) => (
                      <div key={log.id} className="p-2.5 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-semibold text-slate-900">{log.report_code}</span>
                          <Badge variant="outline" className="text-[10px]">
                            {log.channel} · {log.status}
                          </Badge>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          To: {log.recipient_summary} · {log.row_count} row(s)
                        </div>
                        <div className="text-[10px] text-slate-400">{log.dispatched_at}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
