import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Download,
  Eye,
  FilePlus2,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Ticket,
} from 'lucide-react'
import { serviceTicketApi } from '@/api/services'
import type {
  ServiceTicket,
  ServiceTicketChannel,
  ServiceTicketPriority,
  ServiceTicketStatus,
} from '@/types'
import { useAuthStore } from '@/store/authStore'
import { trackDownload } from '@/lib/telemetry'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PaginationControls } from '@/components/ui/pagination'
import { Select } from '@/components/ui/searchable-select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

const STATUS_OPTIONS: ServiceTicketStatus[] = [
  'NEW',
  'ASSIGNED',
  'IN_PROGRESS',
  'ON_HOLD',
  'RESOLVED',
  'CLOSED',
  'REOPENED',
]
const CHANNEL_OPTIONS: ServiceTicketChannel[] = ['WEB', 'IVR', 'WHATSAPP', 'EMAIL', 'IOT_SCADA']
const PRIORITY_OPTIONS: ServiceTicketPriority[] = ['LOW', 'NORMAL', 'HIGH', 'URGENT']

function formatDateTime(val?: string | null): string {
  if (!val) return '—'
  const d = new Date(val.replace(' ', 'T'))
  if (Number.isNaN(d.getTime())) return val
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function priorityBadgeClass(priority: string): string {
  switch (priority) {
    case 'URGENT':
      return 'bg-rose-600 text-white border-rose-700'
    case 'HIGH':
      return 'bg-amber-100 text-amber-900 border-amber-300'
    case 'NORMAL':
      return 'bg-zinc-100 text-zinc-800 border-zinc-200'
    default:
      return 'bg-slate-50 text-slate-600 border-slate-200'
  }
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'NEW':
      return 'bg-sky-100 text-sky-900 border-sky-300'
    case 'ASSIGNED':
      return 'bg-indigo-100 text-indigo-900 border-indigo-300'
    case 'IN_PROGRESS':
      return 'bg-amber-100 text-amber-900 border-amber-300'
    case 'ON_HOLD':
      return 'bg-orange-100 text-orange-900 border-orange-300'
    case 'RESOLVED':
      return 'bg-emerald-100 text-emerald-900 border-emerald-300'
    case 'CLOSED':
      return 'bg-zinc-200 text-zinc-800 border-zinc-300'
    case 'REOPENED':
      return 'bg-rose-100 text-rose-900 border-rose-300'
    default:
      return 'bg-zinc-100 text-zinc-800 border-zinc-200'
  }
}

function channelBadgeClass(channel: string): string {
  switch (channel) {
    case 'IVR':
      return 'bg-violet-50 text-violet-800 border-violet-200'
    case 'WHATSAPP':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200'
    case 'EMAIL':
      return 'bg-blue-50 text-blue-800 border-blue-200'
    case 'IOT_SCADA':
      return 'bg-cyan-50 text-cyan-800 border-cyan-200'
    default:
      return 'bg-zinc-50 text-zinc-800 border-zinc-200'
  }
}

function csvEscape(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val)
  return `"${s.replace(/"/g, '""')}"`
}

export function ServiceTicketsPage() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const { canManageServiceRequests } = useAuthStore()
  const canManage = canManageServiceRequests()

  const [viewMode, setViewMode] = useState<'all' | 'unresolved'>('all')
  const searchQuery = searchParams.get('search') || ''
  const [searchInput, setSearchInput] = useState(searchQuery)
  const [statusFilter, setStatusFilter] = useState('')
  const [channelFilter, setChannelFilter] = useState('')
  const [priorityFilter, setPriorityFilter] = useState('')
  const [customerStatusFilter, setCustomerStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)

  const ticketsQuery = useQuery({
    queryKey: [
      'service-tickets',
      'list',
      page,
      limit,
      statusFilter,
      channelFilter,
      priorityFilter,
      customerStatusFilter,
      searchQuery,
    ],
    queryFn: () =>
      serviceTicketApi.list({
        page,
        limit,
        status: statusFilter || undefined,
        source_channel: channelFilter || undefined,
        priority: priorityFilter || undefined,
        customer_status: customerStatusFilter || undefined,
        search: searchQuery || undefined,
      }),
    retry: false,
  })

  const unresolvedQuery = useQuery({
    queryKey: ['service-tickets', 'unresolved'],
    queryFn: () => serviceTicketApi.unresolved(),
    retry: false,
  })

  const openStatsQuery = useQuery({
    queryKey: ['service-tickets', 'stats-new'],
    queryFn: () => serviceTicketApi.list({ page: 1, limit: 1, status: 'NEW' }),
    retry: false,
  })

  const resolvedStatsQuery = useQuery({
    queryKey: ['service-tickets', 'stats-resolved'],
    queryFn: () => serviceTicketApi.list({ page: 1, limit: 1, status: 'RESOLVED' }),
    retry: false,
  })

  const displayedTickets = useMemo<ServiceTicket[]>(() => {
    if (viewMode === 'unresolved') {
      const list = unresolvedQuery.data || []
      const q = searchQuery.trim().toLowerCase()
      return list.filter((t) => {
        if (statusFilter && t.status !== statusFilter) return false
        if (channelFilter && t.source_channel !== channelFilter) return false
        if (priorityFilter && t.priority !== priorityFilter) return false
        if (!q) return true
        return [
          t.ticket_number,
          t.subject,
          t.customer_name,
          t.customer_phone,
          t.source_reference,
          t.external_customer_ref,
        ]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(q))
      })
    }
    return ticketsQuery.data?.items || []
  }, [viewMode, unresolvedQuery.data, ticketsQuery.data?.items, searchQuery, statusFilter, channelFilter, priorityFilter])

  const pagination = ticketsQuery.data?.pagination || {
    total: displayedTickets.length,
    page,
    limit,
    total_pages: 1,
  }

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['service-tickets'] })
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = searchInput.trim()
    setPage(1)
    if (clean) {
      setSearchParams({ search: clean })
    } else {
      setSearchParams({})
    }
  }

  const handleClearFilters = () => {
    setSearchInput('')
    setStatusFilter('')
    setChannelFilter('')
    setPriorityFilter('')
    setCustomerStatusFilter('')
    setPage(1)
    setSearchParams({})
  }

  const handleExportCsv = () => {
    const headers = [
      'Ticket Number',
      'Status',
      'Priority',
      'Source Channel',
      'Source Reference',
      'Subject',
      'Description',
      'Category',
      'Customer Status',
      'Customer Company',
      'Customer Name',
      'Customer Phone',
      'Customer Email',
      'External Customer Ref',
      'Assigned To',
      'Reported At',
      'Resolved At',
      'Closed At',
      'Created At',
    ]
    const rows = displayedTickets.map((t) => [
      t.ticket_number,
      t.status,
      t.priority,
      t.source_channel,
      t.source_reference || '',
      t.subject,
      t.description,
      t.category_name || '',
      t.customer_status,
      t.linked_customer_company || t.customer_company || '',
      t.linked_customer_name || t.customer_name || '',
      t.customer_phone || t.linked_customer_phone || '',
      t.customer_email || t.linked_customer_email || '',
      t.external_customer_ref || '',
      t.assigned_to_name || '',
      t.reported_at || '',
      t.resolved_at || '',
      t.closed_at || '',
      t.created_at,
    ])
    const csv = [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join(
      '\n'
    )
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const filename = `service_tickets_${new Date().toISOString().slice(0, 10)}.csv`
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    trackDownload({
      source_screen: '/service-requests/tickets',
      download_type: 'SERVICE_TICKETS_CSV',
      filename,
      file_format: 'CSV',
      row_or_byte_count: displayedTickets.length,
    })
  }

  const activeError = (viewMode === 'unresolved' ? unresolvedQuery.error : ticketsQuery.error) as any
  const isLoading = viewMode === 'unresolved' ? unresolvedQuery.isLoading : ticketsQuery.isLoading
  const isFetching = viewMode === 'unresolved' ? unresolvedQuery.isFetching : ticketsQuery.isFetching

  return (
    <div className="space-y-4 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Ticket className="w-5 h-5 text-zinc-900" />
            <h1 id="sr-tickets-title" className="text-lg font-bold tracking-tight text-zinc-900">
              Service Request Tickets
            </h1>
          </div>
          <p className="text-xs text-zinc-500 mt-0.5">
            All multi-channel tickets from{' '}
            <code className="text-[11px] bg-zinc-100 px-1 py-0.5 rounded">/api/service-tickets</code>{' '}
            (WEB, IVR, WhatsApp, Email, IoT/SCADA).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={refreshAll} disabled={isFetching}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={displayedTickets.length === 0}
          >
            <Download className="w-3.5 h-3.5 mr-1.5" />
            Export CSV
          </Button>
          {canManage && (
            <Link to="/service-requests/new">
              <Button type="button" size="sm">
                <FilePlus2 className="w-3.5 h-3.5 mr-1.5" />
                New Request
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-3.5">
            <p className="text-[11px] font-medium text-zinc-500">Total Tickets</p>
            <p className="text-xl font-bold text-zinc-900 mt-0.5">
              {ticketsQuery.data?.pagination?.total ?? '—'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <p className="text-[11px] font-medium text-sky-700">New Intake</p>
            <p className="text-xl font-bold text-sky-900 mt-0.5">
              {openStatsQuery.data?.pagination?.total ?? '—'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <p className="text-[11px] font-medium text-amber-700">Unresolved Customers</p>
            <p className="text-xl font-bold text-amber-900 mt-0.5">
              {unresolvedQuery.data?.length ?? '—'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <p className="text-[11px] font-medium text-emerald-700">Resolved</p>
            <p className="text-xl font-bold text-emerald-900 mt-0.5">
              {resolvedStatsQuery.data?.pagination?.total ?? '—'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-2">
        <div role="tablist" aria-label="Ticket views" className="flex items-center gap-1.5">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'all'}
            onClick={() => {
              setViewMode('all')
              setPage(1)
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
              viewMode === 'all'
                ? 'bg-zinc-900 text-white'
                : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
            }`}
          >
            All Tickets
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'unresolved'}
            onClick={() => setViewMode('unresolved')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
              viewMode === 'unresolved'
                ? 'bg-amber-600 text-white'
                : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
            }`}
          >
            Unresolved Customers
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-semibold ${
                viewMode === 'unresolved' ? 'bg-amber-800/70 text-white' : 'bg-amber-100 text-amber-800'
              }`}
            >
              {unresolvedQuery.data?.length ?? 0}
            </span>
          </button>
        </div>
        {!canManage && (
          <Badge variant="outline" className="text-zinc-600">
            Read-only access for your role
          </Badge>
        )}
      </div>

      {/* Search & Filters */}
      <Card>
        <CardContent className="p-3.5">
          <search>
            <form
              onSubmit={handleSearchSubmit}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
            >
              <div className="lg:col-span-2 space-y-1">
                <Label htmlFor="st-search">Search Tickets</Label>
                <div className="flex gap-1.5">
                  <Input
                    id="st-search"
                    type="search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Ticket #, subject, customer, phone, ref..."
                  />
                  <Button type="submit" size="sm" variant="outline" className="shrink-0 h-8">
                    <Search className="w-3.5 h-3.5" />
                    <span className="sr-only">Search</span>
                  </Button>
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="st-status">Status</Label>
                <Select
                  id="st-status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value)
                    setPage(1)
                  }}
                >
                  <option value="">All statuses</option>
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="st-channel">Channel</Label>
                <Select
                  id="st-channel"
                  value={channelFilter}
                  onChange={(e) => {
                    setChannelFilter(e.target.value)
                    setPage(1)
                  }}
                >
                  <option value="">All channels</option>
                  {CHANNEL_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="st-priority">Priority</Label>
                <Select
                  id="st-priority"
                  value={priorityFilter}
                  onChange={(e) => {
                    setPriorityFilter(e.target.value)
                    setPage(1)
                  }}
                >
                  <option value="">All priorities</option>
                  {PRIORITY_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="flex items-end gap-2">
                {viewMode === 'all' && (
                  <div className="flex-1 space-y-1">
                    <Label htmlFor="st-cust-status">Customer</Label>
                    <Select
                      id="st-cust-status"
                      value={customerStatusFilter}
                      onChange={(e) => {
                        setCustomerStatusFilter(e.target.value)
                        setPage(1)
                      }}
                    >
                      <option value="">All</option>
                      <option value="RESOLVED">Resolved</option>
                      <option value="UNRESOLVED">Unresolved</option>
                    </Select>
                  </div>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 shrink-0"
                  onClick={handleClearFilters}
                >
                  Reset
                </Button>
              </div>
            </form>
          </search>
        </CardContent>
      </Card>

      {/* Error State (explicitly surfaces 403 RBAC errors) */}
      {activeError && (
        <Card className="border-rose-300 bg-rose-50">
          <CardContent className="p-4 flex items-start gap-2.5 text-rose-900">
            <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
            <div className="text-xs space-y-1">
              <p className="font-semibold">
                {activeError.status === 403
                  ? '403 Forbidden — Access Denied by RBAC'
                  : `Failed to load service tickets${activeError.status ? ` (HTTP ${activeError.status})` : ''}`}
              </p>
              <p className="text-rose-800">{activeError.message || 'Unable to fetch tickets.'}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tickets Table */}
      <Card className="overflow-hidden">
        <div
          role="region"
          aria-labelledby="sr-tickets-title"
          tabIndex={0}
          className="focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900"
        >
          <Table tableKey="service-tickets-register">
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Ticket #</TableHead>
                <TableHead scope="col">Channel</TableHead>
                <TableHead scope="col">Subject</TableHead>
                <TableHead scope="col">Customer</TableHead>
                <TableHead scope="col">Match</TableHead>
                <TableHead scope="col">Contact</TableHead>
                <TableHead scope="col">Category</TableHead>
                <TableHead scope="col">Priority</TableHead>
                <TableHead scope="col">Status</TableHead>
                <TableHead scope="col">Assigned To</TableHead>
                <TableHead scope="col">Source Ref</TableHead>
                <TableHead scope="col">External / ATM Ref</TableHead>
                <TableHead scope="col">Reported At</TableHead>
                <TableHead scope="col" className="text-right">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={14} className="text-center py-10 text-zinc-500">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> Loading service tickets...
                    </span>
                  </TableCell>
                </TableRow>
              ) : displayedTickets.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={14} className="text-center py-10 text-zinc-500">
                    No service tickets found for the current filters.
                  </TableCell>
                </TableRow>
              ) : (
                displayedTickets.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-mono font-semibold text-zinc-900">
                      <Link
                        to={`/service-requests/tickets/${t.id}`}
                        className="hover:underline"
                      >
                        {t.ticket_number}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${channelBadgeClass(t.source_channel)}`}
                      >
                        {t.source_channel}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-[240px] truncate" title={t.subject}>
                      {t.subject}
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate">
                      {t.linked_customer_company ||
                        t.customer_company ||
                        t.linked_customer_name ||
                        t.customer_name ||
                        '—'}
                    </TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                          t.customer_status === 'RESOLVED'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {t.customer_status}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-[180px] truncate text-zinc-600">
                      {t.customer_phone || t.customer_email || '—'}
                    </TableCell>
                    <TableCell>{t.category_name || '—'}</TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${priorityBadgeClass(t.priority)}`}
                      >
                        {t.priority}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${statusBadgeClass(t.status)}`}
                      >
                        {t.status}
                      </span>
                    </TableCell>
                    <TableCell>{t.assigned_to_name || 'Unassigned'}</TableCell>
                    <TableCell className="font-mono text-[11px] text-zinc-600 max-w-[160px] truncate">
                      {t.source_reference || '—'}
                    </TableCell>
                    <TableCell className="font-mono text-[11px] text-zinc-600 max-w-[140px] truncate">
                      {t.external_customer_ref || '—'}
                    </TableCell>
                    <TableCell className="text-zinc-600">
                      {formatDateTime(t.reported_at || t.created_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link to={`/service-requests/tickets/${t.id}`}>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-[11px]"
                        >
                          <Eye className="w-3 h-3 mr-1" />
                          View
                        </Button>
                      </Link>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {viewMode === 'all' && (
          <PaginationControls
            currentPage={pagination.page}
            totalPages={pagination.total_pages || 1}
            totalItems={pagination.total}
            limit={limit}
            onPageChange={(p) => setPage(p)}
            onLimitChange={(next) => {
              setLimit(next)
              setPage(1)
            }}
          />
        )}
      </Card>
    </div>
  )
}
