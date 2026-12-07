import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  GitPullRequest,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react'
import { approvalApi, identityApi } from '@/api/services'
import type { ApprovalChain, ApprovalRequestItem } from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PaginationControls } from '@/components/ui/pagination'
import { Select } from '@/components/ui/searchable-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatCurrency } from '@/lib/utils'

type ApprovalsTab = 'inbox' | 'chains' | 'leaves'

export function ApprovalsPage() {
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<ApprovalsTab>('inbox')
  const [search, setSearch] = useState('')
  const [chainFilter, setChainFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [sortBy, setSortBy] = useState('ageing_desc')
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const [inspectTarget, setInspectTarget] = useState<ApprovalRequestItem | null>(null)
  const [decideRemarks, setDecideRemarks] = useState('')

  const [showNewReq, setShowNewReq] = useState(false)
  const [newReq, setNewReq] = useState({
    chain_code: 'GOODWILL_FREE_CALL',
    subject: '',
    monetary_value_inr: '0',
    remarks: '',
  })

  const [newLeave, setNewLeave] = useState({
    user_id: '',
    delegate_user_id: '',
    leave_from: new Date().toISOString().slice(0, 10),
    leave_to: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
    leave_type: 'Planned',
  })

  const inboxQuery = useQuery({
    queryKey: ['ss3-inbox', page, limit, chainFilter, statusFilter, sortBy, search],
    queryFn: () =>
      approvalApi.listInbox({
        page,
        limit,
        chain_code: chainFilter !== 'ALL' ? chainFilter : undefined,
        status: statusFilter !== 'ALL' ? statusFilter : undefined,
        sort_by: sortBy,
        search: search || undefined,
      }),
  })

  const chainsQuery = useQuery({
    queryKey: ['ss3-chains'],
    queryFn: approvalApi.listChains,
  })

  const leavesQuery = useQuery({
    queryKey: ['ss3-leaves'],
    queryFn: approvalApi.listLeaves,
    enabled: tab === 'leaves',
  })

  const usersQuery = useQuery({
    queryKey: ['ss3-users-list'],
    queryFn: identityApi.getUsers,
    enabled: tab === 'leaves',
  })

  const chains = chainsQuery.data || []

  const submitMut = useMutation({
    mutationFn: () =>
      approvalApi.submitRequest({
        chain_code: newReq.chain_code,
        subject: newReq.subject,
        monetary_value_inr: Number(newReq.monetary_value_inr) || 0,
        remarks: newReq.remarks,
      }),
    onSuccess: (res) => {
      setFeedback({ type: 'ok', text: `Approval ${res.request_id} routed cleanly into SS3.` })
      setShowNewReq(false)
      setNewReq({ ...newReq, subject: '', remarks: '' })
      queryClient.invalidateQueries({ queryKey: ['ss3-inbox'] })
    },
    onError: (e: any) => setFeedback({ type: 'err', text: e?.message || 'Submission failed.' }),
  })

  const decideMut = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVE' | 'REJECT' }) =>
      approvalApi.decideRequest(id, decision, decideRemarks),
    onSuccess: (res) => {
      setFeedback({ type: 'ok', text: `Request ${res.request_id} updated -> ${res.status} (Tier ${res.current_tier_order}/${res.max_tier_order}).` })
      setInspectTarget(null)
      setDecideRemarks('')
      queryClient.invalidateQueries({ queryKey: ['ss3-inbox'] })
    },
    onError: (e: any) => setFeedback({ type: 'err', text: e?.message || e?.response?.data?.message || 'Decision blocked by governance rule.' }),
  })

  const sweepMut = useMutation({
    mutationFn: approvalApi.escalateTimeouts,
    onSuccess: (res) => {
      setFeedback({
        type: 'ok',
        text: `AP-02 Sweep Complete: ${res.escalated_count} timeout(s) escalated upward (0 auto-approved), ${res.red_breach_7d_flagged} flagged for 7-day Owner Breach.`,
      })
      queryClient.invalidateQueries({ queryKey: ['ss3-inbox'] })
    },
  })

  const updateChainMut = useMutation({
    mutationFn: (c: ApprovalChain) =>
      approvalApi.updateChain(c.chain_code, {
        escalation_sla_hours: c.escalation_sla_hours,
        hard_breach_days: c.hard_breach_days,
        is_active: !c.is_active,
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Chain configuration saved.' })
      queryClient.invalidateQueries({ queryKey: ['ss3-chains'] })
    },
  })

  const saveLeaveMut = useMutation({
    mutationFn: () =>
      approvalApi.saveLeave({
        user_id: Number(newLeave.user_id),
        delegate_user_id: newLeave.delegate_user_id ? Number(newLeave.delegate_user_id) : undefined,
        leave_from: newLeave.leave_from,
        leave_to: newLeave.leave_to,
        leave_type: newLeave.leave_type,
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'HR Leave delegation window recorded (AP-01 active during dates).' })
      queryClient.invalidateQueries({ queryKey: ['ss3-leaves'] })
      queryClient.invalidateQueries({ queryKey: ['ss3-inbox'] })
    },
    onError: (e: any) => setFeedback({ type: 'err', text: e?.message || 'Failed to add HR leave.' }),
  })

  const stats = inboxQuery.data?.stats

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <Badge variant="outline" className="font-mono text-[10px] bg-slate-100">
            Module 05 (SS3) · SS-10..15 · AP-01..04 · 12 FRS §26 Chains + MA-05
          </Badge>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-1">
            Universal Approvals Inbox &amp; Delegation Governance
          </h1>
          <p className="text-xs text-slate-500">
            Unified multi-tier Maker-Checker &amp; escalation inbox. Timeout strictly escalates (AP-02 Never Auto-Approve); proxy rights strictly require HR leave (AP-01).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => sweepMut.mutate()} disabled={sweepMut.isPending} className="text-xs">
            <Clock className="w-3.5 h-3.5 mr-1.5" />
            Sweep Timeout Escalations (AP-02)
          </Button>
          <Button size="sm" onClick={() => setShowNewReq(true)} className="text-xs">
            <Plus className="w-3.5 h-3.5 mr-1.5" /> Raise Approval Request (SS-10)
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
          <button onClick={() => setFeedback(null)} className="ml-3">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-slate-500 uppercase">Open Approvals</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{stats?.open_count || 0}</div>
            <p className="text-[11px] text-slate-500">{stats?.escalated_count || 0} escalated upward</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-slate-500 uppercase">7-Day Red Breaches (AP-03)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-rose-700">{stats?.breach_7d_count || 0}</div>
            <p className="text-[11px] text-slate-500">Flagged to Owner Non-Compliance Panel</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-slate-500 uppercase">HR Leave Delegations Active</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-700">{stats?.active_hr_leaves_today || 0}</div>
            <p className="text-[11px] text-slate-500">Confirmed HR leaves gating proxy authority</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-slate-500 uppercase">Approved History</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700">{stats?.approved_count || 0}</div>
            <p className="text-[11px] text-slate-500">Full SHA-256 diff trail logged</p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {[
          { id: 'inbox' as const, label: 'Unified Approvals Inbox (SS-14)', icon: GitPullRequest },
          { id: 'chains' as const, label: `Delegation Matrix (${chains.length} Chains · SS-11)`, icon: Settings2 },
          { id: 'leaves' as const, label: 'HR Leave Delegation Calendar (AP-01)', icon: CalendarClock },
        ].map((t) => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                active ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          )
        })}
      </div>

      {tab === 'inbox' && (
        <Card className="overflow-hidden">
          <CardHeader className="py-3 px-4 bg-slate-50/70 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <Input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    setPage(1)
                  }}
                  placeholder="Request ID, subject, requester..."
                  className="pl-8 h-8 text-xs bg-white"
                />
              </div>
              <div className="w-52">
                <Select
                  value={chainFilter}
                  onChange={(e) => {
                    setChainFilter(e.target.value)
                    setPage(1)
                  }}
                  className="h-8 text-xs bg-white"
                  options={[
                    { value: 'ALL', label: 'All Workflows' },
                    ...chains.map((c) => ({ value: c.chain_code, label: c.display_name })),
                  ]}
                />
              </div>
              <div className="w-36">
                <Select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value)
                    setPage(1)
                  }}
                  className="h-8 text-xs bg-white"
                  options={[
                    { value: 'ALL', label: 'All Statuses' },
                    { value: 'PENDING', label: 'Pending' },
                    { value: 'ESCALATED', label: 'Escalated' },
                    { value: 'APPROVED', label: 'Approved' },
                    { value: 'REJECTED', label: 'Rejected' },
                  ]}
                />
              </div>
              <div className="w-36">
                <Select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="h-8 text-xs bg-white"
                  options={[
                    { value: 'ageing_desc', label: 'Sort: Ageing' },
                    { value: 'value_desc', label: 'Sort: Highest Value' },
                    { value: 'newest', label: 'Sort: Newest' },
                  ]}
                />
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <Table tableKey="ss3_approvals_inbox">
              <TableHeader>
                <TableRow>
                  <TableHead>Request ID</TableHead>
                  <TableHead>Workflow &amp; Subject</TableHead>
                  <TableHead>Current Tier</TableHead>
                  <TableHead className="text-right">Value (INR)</TableHead>
                  <TableHead>Age / Breach</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(inboxQuery.data?.data || []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-8 text-slate-500">
                      No matching approval requests found.
                    </TableCell>
                  </TableRow>
                ) : (
                  (inboxQuery.data?.data || []).map((req) => (
                    <TableRow key={req.request_id}>
                      <TableCell className="font-mono text-xs font-bold text-blue-700">{req.request_id}</TableCell>
                      <TableCell>
                        <div className="font-medium text-slate-900 text-xs">{req.subject}</div>
                        <div className="text-[11px] text-slate-500">
                          {req.chain_name} · By {req.requester_name}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        Tier {req.current_tier_order}/{req.max_tier_order}:{' '}
                        <span className="font-medium">{req.current_tier_label || req.primary_role_type}</span>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs font-semibold">
                        {formatCurrency(req.monetary_value_inr)}
                      </TableCell>
                      <TableCell>
                        {req.is_red_breach_7d ? (
                          <Badge variant="destructive" className="text-[10px]">
                            <AlertTriangle className="w-3 h-3 mr-1" /> 7D BREACH ({req.ageing_days || 0}d)
                          </Badge>
                        ) : (
                          <span className="text-xs text-slate-600">{req.ageing_days || 0}d open</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            req.status === 'APPROVED'
                              ? 'success'
                              : req.status === 'REJECTED'
                                ? 'destructive'
                                : 'warning'
                          }
                          className="text-[10px]"
                        >
                          {req.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => setInspectTarget(req)}
                        >
                          Diff &amp; Decide
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
            <PaginationControls
              currentPage={inboxQuery.data?.pagination?.page || 1}
              totalPages={inboxQuery.data?.pagination?.total_pages || 1}
              totalItems={inboxQuery.data?.pagination?.total || 0}
              limit={inboxQuery.data?.pagination?.limit || limit}
              onPageChange={setPage}
              onLimitChange={(l) => {
                setLimit(l)
                setPage(1)
              }}
            />
          </CardContent>
        </Card>
      )}

      {tab === 'chains' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Configurable FRS §26 Delegation Matrix &amp; Maker-Checker Chains</CardTitle>
            <CardDescription>Zero-code configurable SLA windows and multi-tier approval routes.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table tableKey="ss3_chains_matrix">
              <TableHeader>
                <TableRow>
                  <TableHead>Chain Code</TableHead>
                  <TableHead>Workflow &amp; Module</TableHead>
                  <TableHead>Tier Sequence</TableHead>
                  <TableHead>SLA Window</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Toggle</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {chains.map((c) => (
                  <TableRow key={c.chain_code}>
                    <TableCell className="font-mono text-xs font-bold text-blue-700">{c.chain_code}</TableCell>
                    <TableCell>
                      <div className="font-medium text-xs text-slate-900">{c.display_name}</div>
                      <div className="text-[11px] text-slate-500">{c.source_module}</div>
                    </TableCell>
                    <TableCell className="text-xs text-slate-700">
                      {c.tiers.map((t) => `T${t.tier_order}: ${t.tier_label}`).join(' -> ')}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{c.escalation_sla_hours}h / {c.hard_breach_days}d red</TableCell>
                    <TableCell>
                      <Badge variant={c.is_active ? 'success' : 'secondary'}>{c.is_active ? 'Active' : 'Paused'}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => updateChainMut.mutate(c)}>
                        {c.is_active ? 'Pause' : 'Activate'}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {tab === 'leaves' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-blue-600" />
              HR Leave Calendar &amp; Dynamic Delegation Gate (AP-01)
            </CardTitle>
            <CardDescription>
              Delegates are strictly blocked from proxy approval unless the primary manager has an active confirmed leave covering today.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
              <div>
                <Label>Primary Approver *</Label>
                <Select
                  value={newLeave.user_id}
                  onChange={(e) => setNewLeave({ ...newLeave, user_id: e.target.value })}
                  options={[
                    { value: '', label: 'Select Manager...' },
                    ...(usersQuery.data || []).map((u) => ({ value: String(u.id), label: `${u.name} (${u.role_type})` })),
                  ]}
                />
              </div>
              <div>
                <Label>Designated Delegate</Label>
                <Select
                  value={newLeave.delegate_user_id}
                  onChange={(e) => setNewLeave({ ...newLeave, delegate_user_id: e.target.value })}
                  options={[
                    { value: '', label: 'Any Matching Role Delegate' },
                    ...(usersQuery.data || []).map((u) => ({ value: String(u.id), label: `${u.name} (${u.role_type})` })),
                  ]}
                />
              </div>
              <div>
                <Label>Leave From *</Label>
                <Input type="date" value={newLeave.leave_from} onChange={(e) => setNewLeave({ ...newLeave, leave_from: e.target.value })} />
              </div>
              <div>
                <Label>Leave To *</Label>
                <Input type="date" value={newLeave.leave_to} onChange={(e) => setNewLeave({ ...newLeave, leave_to: e.target.value })} />
              </div>
              <Button size="sm" onClick={() => saveLeaveMut.mutate()} disabled={!newLeave.user_id || saveLeaveMut.isPending} className="h-9 text-xs">
                + Record HR Leave
              </Button>
            </div>

            <Table tableKey="ss3_hr_leaves">
              <TableHeader>
                <TableRow>
                  <TableHead>Primary Approver</TableHead>
                  <TableHead>Authorized Delegate</TableHead>
                  <TableHead>From Date</TableHead>
                  <TableHead>To Date</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(leavesQuery.data || []).map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="font-medium text-xs">{l.user_name}</TableCell>
                    <TableCell className="text-xs">{l.delegate_user_name || 'Role Delegate'}</TableCell>
                    <TableCell className="font-mono text-xs">{l.leave_from}</TableCell>
                    <TableCell className="font-mono text-xs">{l.leave_to}</TableCell>
                    <TableCell><Badge variant="success" className="text-[10px]">{l.hr_sync_status}</Badge></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* MODAL: Inspect Diff & Decide */}
      {inspectTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-600" />
                {inspectTarget.request_id} — {inspectTarget.chain_name}
              </h3>
              <button onClick={() => setInspectTarget(null)}><X className="w-4 h-4" /></button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 border">
                <div className="font-semibold text-slate-900">{inspectTarget.subject}</div>
                <div className="text-slate-500 mt-0.5">
                  Requester: {inspectTarget.requester_name} · Value: {formatCurrency(inspectTarget.monetary_value_inr)}
                </div>
              </div>

              {(inspectTarget.diff_payload?.old || inspectTarget.diff_payload?.new) && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded bg-rose-50 border border-rose-200">
                    <div className="font-bold text-[10px] uppercase text-rose-800 mb-1">Before (Old Master)</div>
                    <pre className="text-[11px] font-mono whitespace-pre-wrap">{JSON.stringify(inspectTarget.diff_payload?.old || {}, null, 2)}</pre>
                  </div>
                  <div className="p-2.5 rounded bg-emerald-50 border border-emerald-200">
                    <div className="font-bold text-[10px] uppercase text-emerald-800 mb-1">Proposed After</div>
                    <pre className="text-[11px] font-mono whitespace-pre-wrap">{JSON.stringify(inspectTarget.diff_payload?.new || {}, null, 2)}</pre>
                  </div>
                </div>
              )}

              <div>
                <Label>Checker Remarks (Audited)</Label>
                <Input value={decideRemarks} onChange={(e) => setDecideRemarks(e.target.value)} placeholder="Approval or rejection justification..." />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="outline" size="sm" onClick={() => setInspectTarget(null)}>Close</Button>
              {(inspectTarget.status === 'PENDING' || inspectTarget.status === 'ESCALATED') && (
                <>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={decideMut.isPending}
                    onClick={() => decideMut.mutate({ id: inspectTarget.request_id, decision: 'REJECT' })}
                  >
                    <XCircle className="w-3.5 h-3.5 mr-1" /> Reject
                  </Button>
                  <Button
                    size="sm"
                    className="bg-emerald-700 hover:bg-emerald-800"
                    disabled={decideMut.isPending}
                    onClick={() => decideMut.mutate({ id: inspectTarget.request_id, decision: 'APPROVE' })}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Approve Tier
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: New SS3 Request */}
      {showNewReq && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-sm font-bold">Submit Universal Approval Request (SS-10)</h3>
              <button onClick={() => setShowNewReq(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <Label>Delegation Workflow *</Label>
                <Select
                  value={newReq.chain_code}
                  onChange={(e) => setNewReq({ ...newReq, chain_code: e.target.value })}
                  options={chains.map((c) => ({ value: c.chain_code, label: `${c.chain_code} — ${c.display_name}` }))}
                />
              </div>
              <div>
                <Label>Subject / Request Summary *</Label>
                <Input value={newReq.subject} onChange={(e) => setNewReq({ ...newReq, subject: e.target.value })} />
              </div>
              <div>
                <Label>Monetary Value (INR)</Label>
                <Input type="number" value={newReq.monetary_value_inr} onChange={(e) => setNewReq({ ...newReq, monetary_value_inr: e.target.value })} />
              </div>
              <div>
                <Label>Context Notes</Label>
                <Input value={newReq.remarks} onChange={(e) => setNewReq({ ...newReq, remarks: e.target.value })} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="outline" size="sm" onClick={() => setShowNewReq(false)}>Cancel</Button>
              <Button size="sm" onClick={() => submitMut.mutate()} disabled={!newReq.subject.trim() || submitMut.isPending}>
                Route Through SS3
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
