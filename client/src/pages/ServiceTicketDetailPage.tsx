import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  History,
  Link2,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  RefreshCw,
  ShieldAlert,
  Ticket,
  Upload,
  UserCheck,
} from 'lucide-react'
import { customerApi, identityApi, serviceTicketApi } from '@/api/services'
import type { Customer, ServiceTicketStatus, User } from '@/types'
import { useAuthStore } from '@/store/authStore'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/searchable-select'

const STATUS_OPTIONS: ServiceTicketStatus[] = [
  'NEW',
  'ASSIGNED',
  'IN_PROGRESS',
  'ON_HOLD',
  'RESOLVED',
  'CLOSED',
  'REOPENED',
]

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

export function ServiceTicketDetailPage() {
  const { id } = useParams<{ id: string }>()
  const ticketId = Number(id)
  const isValidId = Number.isInteger(ticketId) && ticketId > 0

  const queryClient = useQueryClient()
  const { canManageServiceRequests } = useAuthStore()
  const canManage = canManageServiceRequests()

  const [actionFeedback, setActionFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  )

  // Draft values fall back to loaded ticket state without cascading effects
  const [nextStatusDraft, setNextStatusDraft] = useState<string | null>(null)
  const [statusRemarks, setStatusRemarks] = useState('')
  const [assigneeDraft, setAssigneeDraft] = useState<string | null>(null)
  const [assignRemarks, setAssignRemarks] = useState('')
  const [linkCustomerDraft, setLinkCustomerDraft] = useState<string | null>(null)
  const [linkRemarks, setLinkRemarks] = useState('')
  const [noteText, setNoteText] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)

  const detailQuery = useQuery({
    queryKey: ['service-tickets', 'detail', ticketId],
    queryFn: () => serviceTicketApi.getById(ticketId),
    enabled: isValidId,
    retry: false,
  })

  const usersQuery = useQuery({
    queryKey: ['users', 'sr-assignees'],
    queryFn: () => identityApi.getUsers(),
    enabled: isValidId && canManage,
    retry: false,
  })

  const customersQuery = useQuery({
    queryKey: ['customers', 'sr-link-list'],
    queryFn: async () => {
      const res = await customerApi.getAll({ all: true })
      return Array.isArray(res) ? res : res.data || []
    },
    enabled: isValidId && canManage,
    retry: false,
  })

  const ticket = detailQuery.data
  const nextStatus = nextStatusDraft ?? ticket?.status ?? ''
  const assigneeId = assigneeDraft ?? (ticket?.assigned_to ? String(ticket.assigned_to) : '')
  const linkCustomerId =
    linkCustomerDraft ?? (ticket?.customer_id ? String(ticket.customer_id) : '')

  const refreshTicket = () => {
    queryClient.invalidateQueries({ queryKey: ['service-tickets'] })
  }

  const updateStatusMutation = useMutation({
    mutationFn: () => serviceTicketApi.updateStatus(ticketId, nextStatus, statusRemarks),
    onSuccess: () => {
      setStatusRemarks('')
      setNextStatusDraft(null)
      setActionFeedback({ type: 'ok', text: `Status updated to ${nextStatus}.` })
      refreshTicket()
    },
    onError: (err: any) =>
      setActionFeedback({ type: 'err', text: err?.message || 'Unable to update status.' }),
  })

  const assignMutation = useMutation({
    mutationFn: () => serviceTicketApi.assign(ticketId, Number(assigneeId), assignRemarks),
    onSuccess: () => {
      setAssignRemarks('')
      setAssigneeDraft(null)
      setActionFeedback({ type: 'ok', text: 'Assignee updated.' })
      refreshTicket()
    },
    onError: (err: any) =>
      setActionFeedback({ type: 'err', text: err?.message || 'Unable to assign ticket.' }),
  })

  const linkCustomerMutation = useMutation({
    mutationFn: () =>
      serviceTicketApi.linkCustomer(ticketId, Number(linkCustomerId), linkRemarks),
    onSuccess: () => {
      setLinkRemarks('')
      setLinkCustomerDraft(null)
      setActionFeedback({ type: 'ok', text: 'Customer linked to ticket.' })
      refreshTicket()
    },
    onError: (err: any) =>
      setActionFeedback({ type: 'err', text: err?.message || 'Unable to link customer.' }),
  })

  const addNoteMutation = useMutation({
    mutationFn: () => serviceTicketApi.addNote(ticketId, noteText),
    onSuccess: () => {
      setNoteText('')
      setActionFeedback({ type: 'ok', text: 'Note added to ticket timeline.' })
      refreshTicket()
    },
    onError: (err: any) =>
      setActionFeedback({ type: 'err', text: err?.message || 'Unable to add note.' }),
  })

  const uploadAttachmentMutation = useMutation({
    mutationFn: () => serviceTicketApi.uploadAttachment(ticketId, selectedFile!),
    onSuccess: () => {
      setSelectedFile(null)
      setActionFeedback({ type: 'ok', text: 'Attachment uploaded.' })
      refreshTicket()
    },
    onError: (err: any) =>
      setActionFeedback({ type: 'err', text: err?.message || 'Unable to upload attachment.' }),
  })

  const handleDownloadAttachment = async (attachmentId: number, fileName: string) => {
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

  if (!isValidId) {
    return (
      <div className="space-y-4 pb-10">
        <Link to="/service-requests/tickets">
          <Button type="button" variant="outline" size="sm">
            <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
            Back to Tickets
          </Button>
        </Link>
        <Card className="border-rose-300 bg-rose-50">
          <CardContent className="p-4 text-xs text-rose-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>Invalid service ticket ID.</span>
          </CardContent>
        </Card>
      </div>
    )
  }

  const err = detailQuery.error as any

  return (
    <div className="space-y-4 pb-10">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Link to="/service-requests/tickets">
              <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs">
                <ArrowLeft className="w-3.5 h-3.5 mr-1" />
                Back
              </Button>
            </Link>
            <Ticket className="w-4 h-4 text-zinc-700 shrink-0" />
            <h1 className="text-lg font-bold tracking-tight text-zinc-900 font-mono truncate">
              {ticket ? ticket.ticket_number : `Ticket #${ticketId}`}
            </h1>
          </div>
          {ticket && <p className="text-sm text-zinc-600 break-words">{ticket.subject}</p>}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!canManage && (
            <Badge variant="outline" className="text-zinc-600">
              Read-only access
            </Badge>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={refreshTicket}
            disabled={detailQuery.isFetching}
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${detailQuery.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Feedback Banner */}
      {actionFeedback && (
        <div
          role="status"
          className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-center gap-2 ${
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

      {/* Loading / Error States */}
      {detailQuery.isLoading ? (
        <Card>
          <CardContent className="p-10 text-center text-xs text-zinc-500">
            <Loader2 className="w-4 h-4 animate-spin inline mr-2" />
            Loading ticket details...
          </CardContent>
        </Card>
      ) : detailQuery.isError ? (
        <Card className="border-rose-300 bg-rose-50">
          <CardContent className="p-4 flex items-start gap-2.5 text-rose-900 text-xs">
            <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
            <div className="space-y-1">
              <p className="font-semibold">
                {err?.status === 403
                  ? '403 Forbidden — Access Denied by RBAC'
                  : err?.status === 404
                    ? 'Service ticket not found'
                    : `Unable to load service ticket${err?.status ? ` (HTTP ${err.status})` : ''}`}
              </p>
              <p className="text-rose-800">{err?.message || 'Please try again.'}</p>
            </div>
          </CardContent>
        </Card>
      ) : ticket ? (
        <>
          {/* Status / Priority / Channel Badges */}
          <div className="flex flex-wrap items-center gap-2">
            <span className={`px-2.5 py-0.5 rounded text-xs font-semibold border ${statusBadgeClass(ticket.status)}`}>
              Status: {ticket.status}
            </span>
            <span className={`px-2.5 py-0.5 rounded text-xs font-semibold border ${priorityBadgeClass(ticket.priority)}`}>
              Priority: {ticket.priority}
            </span>
            <span className={`px-2.5 py-0.5 rounded text-xs font-semibold border ${channelBadgeClass(ticket.source_channel)}`}>
              Channel: {ticket.source_channel}
            </span>
            <span
              className={`px-2.5 py-0.5 rounded text-xs font-semibold border ${
                ticket.customer_status === 'RESOLVED'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              Customer: {ticket.customer_status}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left Main Content */}
            <div className="lg:col-span-8 space-y-4">
              {/* Ticket Metadata */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle>Ticket Details</CardTitle>
                  <CardDescription>Complete intake, customer, and SLA timestamp metadata.</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Ticket ID</span>
                      <span className="font-mono font-medium text-zinc-900">{ticket.id}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Category</span>
                      <span className="text-zinc-900">{ticket.category_name || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Assigned To</span>
                      <span className="text-zinc-900 font-medium">{ticket.assigned_to_name || 'Unassigned'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Linked Customer</span>
                      <span className="text-zinc-900">
                        {ticket.linked_customer_company || ticket.linked_customer_name || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Caller / Company</span>
                      <span className="text-zinc-900">
                        {[ticket.customer_name, ticket.customer_company].filter(Boolean).join(' · ') || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Phone / Email</span>
                      <span className="text-zinc-900 break-all">
                        {[ticket.customer_phone, ticket.customer_email].filter(Boolean).join(' · ') || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Source Reference</span>
                      <span className="font-mono text-zinc-900 break-all">{ticket.source_reference || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">External / ATM Ref</span>
                      <span className="font-mono text-zinc-900 break-all">{ticket.external_customer_ref || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Reported At</span>
                      <span className="text-zinc-900">{formatDateTime(ticket.reported_at)}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Created At</span>
                      <span className="text-zinc-900">{formatDateTime(ticket.created_at)}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Resolved At</span>
                      <span className="text-zinc-900">{formatDateTime(ticket.resolved_at)}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Closed At</span>
                      <span className="text-zinc-900">{formatDateTime(ticket.closed_at)}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">Last Updated</span>
                      <span className="text-zinc-900">{formatDateTime(ticket.updated_at)}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Description */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle>Description &amp; Intake Notes</CardTitle>
                </CardHeader>
                <CardContent>
                  <pre className="whitespace-pre-wrap break-words font-sans text-xs text-zinc-800 leading-relaxed bg-zinc-50/70 border border-zinc-200 rounded-lg p-3.5">
                    {ticket.description}
                  </pre>
                </CardContent>
              </Card>

              {/* Attachments */}
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-1.5">
                      <Paperclip className="w-4 h-4 text-zinc-600" />
                      Attachments ({ticket.attachments?.length || 0})
                    </CardTitle>
                    {canManage && (
                      <div className="flex flex-wrap items-center gap-2">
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
                          <Upload className="w-3.5 h-3.5 mr-1" />
                          Upload
                        </Button>
                      </div>
                    )}
                  </div>
                  <CardDescription>Files up to 5 MB attached to this ticket.</CardDescription>
                </CardHeader>
                <CardContent>
                  {ticket.attachments && ticket.attachments.length > 0 ? (
                    <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white">
                      {ticket.attachments.map((att) => (
                        <li
                          key={att.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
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
                            className="h-7 px-2.5 text-[11px] shrink-0"
                            onClick={() => handleDownloadAttachment(att.id, att.file_name)}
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
                </CardContent>
              </Card>

              {/* Activity Timeline */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-1.5">
                    <History className="w-4 h-4 text-zinc-600" />
                    Activity &amp; History ({ticket.history?.length || 0})
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {ticket.history && ticket.history.length > 0 ? (
                    <ol className="space-y-3 border-l-2 border-zinc-200 pl-4 ml-1">
                      {ticket.history.map((h) => (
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
                </CardContent>
              </Card>
            </div>

            {/* Right Sidebar Actions */}
            {canManage && (
              <aside className="lg:col-span-4 space-y-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle>Update Status</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    <div className="space-y-1">
                      <Label htmlFor="td-status">Status</Label>
                      <Select
                        id="td-status"
                        value={nextStatus}
                        onChange={(e) => setNextStatusDraft(e.target.value)}
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="td-status-remarks">Remarks</Label>
                      <Input
                        id="td-status-remarks"
                        value={statusRemarks}
                        onChange={(e) => setStatusRemarks(e.target.value)}
                        placeholder="Optional remarks"
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      disabled={updateStatusMutation.isPending || !nextStatus}
                      onClick={() => updateStatusMutation.mutate()}
                    >
                      Save Status
                    </Button>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4 text-zinc-600" />
                      Assign Engineer / Agent
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    <div className="space-y-1">
                      <Label htmlFor="td-assignee">Assignee</Label>
                      <Select
                        id="td-assignee"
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
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="td-assign-remarks">Assignment Remarks</Label>
                      <Input
                        id="td-assign-remarks"
                        value={assignRemarks}
                        onChange={(e) => setAssignRemarks(e.target.value)}
                        placeholder="Optional remarks"
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      disabled={assignMutation.isPending || !assigneeId}
                      onClick={() => assignMutation.mutate()}
                    >
                      Assign Ticket
                    </Button>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-1.5">
                      <Link2 className="w-4 h-4 text-zinc-600" />
                      Link Customer Master
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    <div className="space-y-1">
                      <Label htmlFor="td-customer">Customer</Label>
                      <Select
                        id="td-customer"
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
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="td-link-remarks">Linking Remarks</Label>
                      <Input
                        id="td-link-remarks"
                        value={linkRemarks}
                        onChange={(e) => setLinkRemarks(e.target.value)}
                        placeholder="Optional remarks"
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      disabled={linkCustomerMutation.isPending || !linkCustomerId}
                      onClick={() => linkCustomerMutation.mutate()}
                    >
                      Link Customer
                    </Button>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-1.5">
                      <MessageSquarePlus className="w-4 h-4 text-zinc-600" />
                      Add Note
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    <div className="space-y-1">
                      <Label htmlFor="td-note">Internal Follow-Up Note</Label>
                      <textarea
                        id="td-note"
                        rows={3}
                        value={noteText}
                        onChange={(e) => setNoteText(e.target.value)}
                        placeholder="Write an internal follow-up note..."
                        className="w-full rounded-none border-0 border-b border-zinc-300 bg-transparent px-1 py-1 text-xs focus:outline-hidden focus:border-zinc-900"
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      disabled={addNoteMutation.isPending || !noteText.trim()}
                      onClick={() => addNoteMutation.mutate()}
                    >
                      Post Note
                    </Button>
                  </CardContent>
                </Card>
              </aside>
            )}
          </div>
        </>
      ) : null}
    </div>
  )
}
