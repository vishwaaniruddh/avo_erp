import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  FilePlus2,
  History,
  Link2,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  RefreshCw,
  Search,
  ShieldAlert,
  Ticket,
  Upload,
  UserCheck,
  X,
} from 'lucide-react'
import { customerApi, identityApi, serviceTicketApi } from '@/api/services'
import type {
  Customer,
  ServiceTicket,
  ServiceTicketChannel,
  ServiceTicketPriority,
  ServiceTicketStatus,
  User,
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

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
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

  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(null)
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const pressedOutsideRef = useRef(false)
  const [actionFeedback, setActionFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  )

  // Modal action draft fields (fall back to loaded ticket values)
  const [nextStatusDraft, setNextStatusDraft] = useState<string | null>(null)
  const [statusRemarks, setStatusRemarks] = useState('')
  const [assigneeDraft, setAssigneeDraft] = useState<string | null>(null)
  const [assignRemarks, setAssignRemarks] = useState('')
  const [linkCustomerDraft, setLinkCustomerDraft] = useState<string | null>(null)
  const [linkRemarks, setLinkRemarks] = useState('')
  const [noteText, setNoteText] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)

  // Native <dialog> open / close lifecycle
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (selectedTicketId !== null) {
      if (!dialog.open) {
        dialog.showModal()
      }
    } else if (dialog.open) {
      dialog.close()
    }
  }, [selectedTicketId])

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

  const detailQuery = useQuery({
    queryKey: ['service-tickets', 'detail', selectedTicketId],
    queryFn: () => serviceTicketApi.getById(selectedTicketId!),
    enabled: selectedTicketId !== null,
    retry: false,
  })

  const usersQuery = useQuery({
    queryKey: ['users', 'sr-assignees'],
    queryFn: () => identityApi.getUsers(),
    enabled: selectedTicketId !== null && canManage,
    retry: false,
  })

  const customersQuery = useQuery({
    queryKey: ['customers', 'sr-link-list'],
    queryFn: async () => {
      const res = await customerApi.getAll({ all: true })
      return Array.isArray(res) ? res : res.data || []
    },
    enabled: selectedTicketId !== null && canManage,
    retry: false,
  })

  const activeTicket = detailQuery.data
  const nextStatus = nextStatusDraft ?? activeTicket?.status ?? ''
  const assigneeId =
    assigneeDraft ?? (activeTicket?.assigned_to ? String(activeTicket.assigned_to) : '')
  const linkCustomerId =
    linkCustomerDraft ?? (activeTicket?.customer_id ? String(activeTicket.customer_id) : '')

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

  const updateStatusMutation = useMutation({
    mutationFn: () => serviceTicketApi.updateStatus(selectedTicketId!, nextStatus, statusRemarks),
    onSuccess: () => {
      setStatusRemarks('')
      setNextStatusDraft(null)
      setActionFeedback({ type: 'ok', text: `Status updated to ${nextStatus}.` })
      refreshAll()
    },
    onError: (err: any) =>
      setActionFeedback({ type: 'err', text: err?.message || 'Unable to update status.' }),
  })

  const assignMutation = useMutation({
    mutationFn: () =>
      serviceTicketApi.assign(selectedTicketId!, Number(assigneeId), assignRemarks),
    onSuccess: () => {
      setAssignRemarks('')
      setAssigneeDraft(null)
      setActionFeedback({ type: 'ok', text: 'Assignee updated.' })
      refreshAll()
    },
    onError: (err: any) =>
      setActionFeedback({ type: 'err', text: err?.message || 'Unable to assign ticket.' }),
  })

  const linkCustomerMutation = useMutation({
    mutationFn: () =>
      serviceTicketApi.linkCustomer(selectedTicketId!, Number(linkCustomerId), linkRemarks),
    onSuccess: () => {
      setLinkRemarks('')
      setLinkCustomerDraft(null)
      setActionFeedback({ type: 'ok', text: 'Customer linked to ticket.' })
      refreshAll()
    },
    onError: (err: any) =>
      setActionFeedback({ type: 'err', text: err?.message || 'Unable to link customer.' }),
  })

  const addNoteMutation = useMutation({
    mutationFn: () => serviceTicketApi.addNote(selectedTicketId!, noteText),
    onSuccess: () => {
      setNoteText('')
      setActionFeedback({ type: 'ok', text: 'Note added to ticket timeline.' })
      refreshAll()
    },
    onError: (err: any) =>
      setActionFeedback({ type: 'err', text: err?.message || 'Unable to add note.' }),
  })

  const uploadAttachmentMutation = useMutation({
    mutationFn: () => serviceTicketApi.uploadAttachment(selectedTicketId!, selectedFile!),
    onSuccess: () => {
      setSelectedFile(null)
      setActionFeedback({ type: 'ok', text: 'Attachment uploaded.' })
      refreshAll()
    },
    onError: (err: any) =>
      setActionFeedback({ type: 'err', text: err?.message || 'Unable to upload attachment.' }),
  })

  const handleDownloadAttachment = async (ticketId: number, attachmentId: number, fileName: string) => {
    try {
      const blob = await serviceTicketApi.downloadAttachmentBlob(ticketId, attachmentId)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (err: any) {
      setActionFeedback({ type: 'err', text: err?.message || 'Unable to download attachment.' })
    }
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

  const openTicketModal = (ticketId: number) => {
    setActionFeedback(null)
    setNextStatusDraft(null)
    setStatusRemarks('')
    setAssigneeDraft(null)
    setAssignRemarks('')
    setLinkCustomerDraft(null)
    setLinkRemarks('')
    setNoteText('')
    setSelectedFile(null)
    setSelectedTicketId(ticketId)
  }

  const closeTicketModal = () => {
    setSelectedTicketId(null)
    setActionFeedback(null)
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

      {/* Error State (explicitly surfaces 403 RBAC errors!) */}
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
                      <button
                        type="button"
                        onClick={() => openTicketModal(t.id)}
                        className="hover:underline text-left cursor-pointer"
                      >
                        {t.ticket_number}
                      </button>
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
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => openTicketModal(t.id)}
                      >
                        <Eye className="w-3 h-3 mr-1" />
                        View
                      </Button>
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

      {/* Native <dialog> Ticket Detail & Actions Modal */}
      <dialog
        ref={dialogRef}
        aria-labelledby="ticket-dialog-title"
        onCancel={(e) => {
          e.preventDefault()
          closeTicketModal()
        }}
        onClose={() => {
          if (dialogRef.current) dialogRef.current.returnValue = ''
          closeTicketModal()
        }}
        onPointerDown={(e) => {
          const dialog = dialogRef.current
          if (!dialog) return
          const r = dialog.getBoundingClientRect()
          pressedOutsideRef.current =
            e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
        }}
        onPointerUp={(e) => {
          const dialog = dialogRef.current
          if (!dialog || !pressedOutsideRef.current) return
          const r = dialog.getBoundingClientRect()
          const releasedOutside =
            e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
          if (releasedOutside) {
            closeTicketModal()
          }
          pressedOutsideRef.current = false
        }}
        className="m-auto w-[min(96vw,56rem)] max-h-[90vh] rounded-xl border border-zinc-200 bg-white p-0 text-zinc-900 shadow-2xl overflow-hidden"
      >
        <div className="flex flex-col max-h-[90vh]">
          <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-zinc-200 bg-zinc-50 shrink-0">
            <div className="min-w-0">
              <h1 id="ticket-dialog-title" className="text-base font-bold text-zinc-900 truncate">
                {activeTicket ? activeTicket.ticket_number : 'Ticket Details'}
              </h1>
              {activeTicket && (
                <p className="text-xs text-zinc-600 mt-0.5 truncate">{activeTicket.subject}</p>
              )}
            </div>
            <button
              type="button"
              onClick={closeTicketModal}
              aria-label="Close ticket details"
              className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="overflow-y-auto p-5 space-y-5 flex-1">
            {actionFeedback && (
              <div
                role="status"
                className={`rounded-md border px-3 py-2 text-xs flex items-center gap-2 ${
                  actionFeedback.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-rose-200 bg-rose-50 text-rose-900'
                }`}
              >
                {actionFeedback.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{actionFeedback.text}</span>
              </div>
            )}

            {detailQuery.isLoading ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                <Loader2 className="w-4 h-4 animate-spin inline mr-2" />
                Loading ticket details...
              </div>
            ) : detailQuery.isError ? (
              <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                {(detailQuery.error as any)?.message || 'Unable to load ticket details.'}
              </div>
            ) : activeTicket ? (
              <>
                {/* Badges Row */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${statusBadgeClass(activeTicket.status)}`}>
                    {activeTicket.status}
                  </span>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${priorityBadgeClass(activeTicket.priority)}`}>
                    Priority: {activeTicket.priority}
                  </span>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${channelBadgeClass(activeTicket.source_channel)}`}>
                    Channel: {activeTicket.source_channel}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                      activeTicket.customer_status === 'RESOLVED'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    Customer: {activeTicket.customer_status}
                  </span>
                </div>

                {/* Full Metadata Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 rounded-lg border border-zinc-200 p-3.5 bg-zinc-50/50 text-xs">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Ticket ID</span>
                    <span className="font-mono font-medium">{activeTicket.id}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Category</span>
                    <span>{activeTicket.category_name || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Assigned To</span>
                    <span>{activeTicket.assigned_to_name || 'Unassigned'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Linked Customer</span>
                    <span>
                      {activeTicket.linked_customer_company || activeTicket.linked_customer_name || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Caller / Company</span>
                    <span>
                      {[activeTicket.customer_name, activeTicket.customer_company].filter(Boolean).join(' · ') || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Phone / Email</span>
                    <span className="break-all">
                      {[activeTicket.customer_phone, activeTicket.customer_email].filter(Boolean).join(' · ') || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Source Reference</span>
                    <span className="font-mono break-all">{activeTicket.source_reference || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">External / ATM Ref</span>
                    <span className="font-mono break-all">{activeTicket.external_customer_ref || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Reported At</span>
                    <span>{formatDateTime(activeTicket.reported_at)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Resolved At</span>
                    <span>{formatDateTime(activeTicket.resolved_at)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Closed At</span>
                    <span>{formatDateTime(activeTicket.closed_at)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Updated At</span>
                    <span>{formatDateTime(activeTicket.updated_at)}</span>
                  </div>
                </div>

                {/* Description */}
                <div className="space-y-1.5">
                  <h2 className="text-xs font-semibold text-zinc-900">Description &amp; Intake Details</h2>
                  <pre className="whitespace-pre-wrap break-words font-sans text-xs text-zinc-800 bg-white border border-zinc-200 rounded-lg p-3 leading-relaxed">
                    {activeTicket.description}
                  </pre>
                </div>

                {/* Actions (RBAC gated) */}
                {canManage && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* Update Status */}
                    <div className="rounded-lg border border-zinc-200 p-3 space-y-2">
                      <h3 className="text-xs font-semibold text-zinc-900">Update Status</h3>
                      <Select
                        aria-label="New ticket status"
                        value={nextStatus}
                        onChange={(e) => setNextStatusDraft(e.target.value)}
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </Select>
                      <Input
                        value={statusRemarks}
                        onChange={(e) => setStatusRemarks(e.target.value)}
                        placeholder="Remarks (optional)"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={updateStatusMutation.isPending || !nextStatus}
                        onClick={() => updateStatusMutation.mutate()}
                      >
                        Save Status
                      </Button>
                    </div>

                    {/* Assign User */}
                    <div className="rounded-lg border border-zinc-200 p-3 space-y-2">
                      <h3 className="text-xs font-semibold text-zinc-900 flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5" /> Assign Engineer / Agent
                      </h3>
                      <Select
                        aria-label="Assign user"
                        value={assigneeId}
                        onChange={(e) => setAssigneeDraft(e.target.value)}
                      >
                        <option value="">Select user...</option>
                        {(usersQuery.data || []).map((u: User) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.role_type} · {u.level})
                          </option>
                        ))}
                      </Select>
                      <Input
                        value={assignRemarks}
                        onChange={(e) => setAssignRemarks(e.target.value)}
                        placeholder="Assignment remarks (optional)"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={assignMutation.isPending || !assigneeId}
                        onClick={() => assignMutation.mutate()}
                      >
                        Assign Ticket
                      </Button>
                    </div>

                    {/* Link Customer */}
                    <div className="rounded-lg border border-zinc-200 p-3 space-y-2">
                      <h3 className="text-xs font-semibold text-zinc-900 flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5" /> Link Customer Master
                      </h3>
                      <Select
                        aria-label="Select customer to link"
                        value={linkCustomerId}
                        onChange={(e) => setLinkCustomerDraft(e.target.value)}
                      >
                        <option value="">Select customer...</option>
                        {(customersQuery.data || []).map((c: Customer) => (
                          <option key={c.id} value={c.id}>
                            {c.company ? `${c.company} (${c.name})` : c.name}
                          </option>
                        ))}
                      </Select>
                      <Input
                        value={linkRemarks}
                        onChange={(e) => setLinkRemarks(e.target.value)}
                        placeholder="Linking remarks (optional)"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={linkCustomerMutation.isPending || !linkCustomerId}
                        onClick={() => linkCustomerMutation.mutate()}
                      >
                        Link Customer
                      </Button>
                    </div>

                    {/* Add Note */}
                    <div className="rounded-lg border border-zinc-200 p-3 space-y-2">
                      <h3 className="text-xs font-semibold text-zinc-900 flex items-center gap-1.5">
                        <MessageSquarePlus className="w-3.5 h-3.5" /> Add Note
                      </h3>
                      <textarea
                        rows={2}
                        value={noteText}
                        onChange={(e) => setNoteText(e.target.value)}
                        placeholder="Add internal follow-up note..."
                        className="w-full rounded-none border-0 border-b border-zinc-300 bg-transparent px-1 py-1 text-xs focus:outline-hidden focus:border-zinc-900"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={addNoteMutation.isPending || !noteText.trim()}
                        onClick={() => addNoteMutation.mutate()}
                      >
                        Post Note
                      </Button>
                    </div>
                  </div>
                )}

                {/* Attachments */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-xs font-semibold text-zinc-900 flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5" />
                      Attachments ({activeTicket.attachments?.length || 0})
                    </h2>
                    {canManage && (
                      <div className="flex items-center gap-2">
                        <input
                          type="file"
                          aria-label="Choose attachment file"
                          onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                          className="text-[11px] file:mr-2 file:py-1 file:px-2 file:rounded file:border file:border-zinc-300 file:bg-zinc-50 file:text-[11px] file:cursor-pointer"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!selectedFile || uploadAttachmentMutation.isPending}
                          onClick={() => uploadAttachmentMutation.mutate()}
                        >
                          <Upload className="w-3 h-3 mr-1" />
                          Upload
                        </Button>
                      </div>
                    )}
                  </div>
                  {activeTicket.attachments && activeTicket.attachments.length > 0 ? (
                    <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white">
                      {activeTicket.attachments.map((att) => (
                        <li
                          key={att.id}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-zinc-900 truncate">{att.file_name}</p>
                            <p className="text-[10px] text-zinc-500">
                              {att.mime_type || 'file'} &middot; {formatBytes(att.file_size)} &middot;{' '}
                              {formatDateTime(att.created_at)}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-[11px] shrink-0"
                            onClick={() =>
                              handleDownloadAttachment(activeTicket.id, att.id, att.file_name)
                            }
                          >
                            <Download className="w-3 h-3 mr-1" />
                            Download
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-zinc-500">No attachments uploaded yet.</p>
                  )}
                </div>

                {/* History Timeline */}
                <div className="space-y-2">
                  <h2 className="text-xs font-semibold text-zinc-900 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5" />
                    Activity &amp; History ({activeTicket.history?.length || 0})
                  </h2>
                  {activeTicket.history && activeTicket.history.length > 0 ? (
                    <ol className="space-y-2 border-l-2 border-zinc-200 pl-3.5 ml-1">
                      {activeTicket.history.map((h) => (
                        <li key={h.id} className="text-xs space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-zinc-900">{h.action}</span>
                            {(h.old_value || h.new_value) && (
                              <span className="font-mono text-[10px] text-zinc-600 bg-zinc-100 px-1.5 py-0.5 rounded">
                                {h.old_value || '—'} → {h.new_value || '—'}
                              </span>
                            )}
                            <span className="text-[10px] text-zinc-500">
                              {formatDateTime(h.created_at)}
                            </span>
                          </div>
                          {h.remarks && <p className="text-zinc-700">{h.remarks}</p>}
                          {h.user_name && (
                            <p className="text-[10px] text-zinc-500">
                              By {h.user_name}
                              {h.user_role_type ? ` (${h.user_role_type})` : ''}
                            </p>
                          )}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-xs text-zinc-500">No history records found.</p>
                  )}
                </div>
              </>
            ) : null}
          </div>

          <div className="flex justify-end px-5 py-3 border-t border-zinc-200 bg-zinc-50 shrink-0">
            <Button type="button" variant="outline" size="sm" onClick={closeTicketModal}>
              Close
            </Button>
          </div>
        </div>
      </dialog>
    </div>
  )
}
