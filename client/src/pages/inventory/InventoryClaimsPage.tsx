import { useId, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  AlertTriangle,
  Award,
  CheckCircle2,
  Lock,
  Plus,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import { inventoryApi, mastersApi } from '@/api/services'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PaginationControls } from '@/components/ui/pagination'
import { useClientPagination } from '@/hooks/useClientPagination'
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAuthStore } from '@/store/authStore'
import { useSiteSettingsStore } from '@/store/siteSettingsStore'
import type { CarrierScorecard, CourierMaster, TransitLossClaim } from '@/types'

import { Select } from '@/components/ui/searchable-select'
export function InventoryClaimsPage() {
  const queryClient = useQueryClient()
  const baseId = useId()
  const { canCfoWriteOffClaims } = useAuthStore()
  const isCfoAuthorized = canCfoWriteOffClaims()
  const siteSettings = useSiteSettingsStore((s) => s.settings)
  const sym = siteSettings.currency_symbol || '₹'
  const loc = siteSettings.currency_locale || 'en-IN'

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [isNewOpen, setIsNewOpen] = useState(false)
  const [lrNumber, setLrNumber] = useState('')
  const [courierId, setCourierId] = useState('')
  const [transporter, setTransporter] = useState('')
  const [invoiceRef, setInvoiceRef] = useState('')
  const [equipment, setEquipment] = useState('')
  const [claimValue, setClaimValue] = useState('')
  const [recoveredAmt, setRecoveredAmt] = useState('')
  const [surveyorNotes, setSurveyorNotes] = useState('')

  // FR-11 CFO Write-Off Modal
  const [writeOffTarget, setWriteOffTarget] = useState<TransitLossClaim | null>(null)
  const [cfoJustification, setCfoJustification] = useState('')

  const { data: claims = [], isLoading } = useQuery<TransitLossClaim[]>({
    queryKey: ['inventory-claims'],
    queryFn: inventoryApi.getClaims,
  })
  const { data: scorecards = [] } = useQuery<CarrierScorecard[]>({
    queryKey: ['inventory-scorecard'],
    queryFn: inventoryApi.getCarrierScorecards,
  })
  const claimsPagination = useClientPagination(claims, 20)
  const scorecardsPagination = useClientPagination(scorecards, 20)
  const { data: couriers = [] } = useQuery<CourierMaster[]>({
    queryKey: ['masters-couriers'],
    queryFn: () => mastersApi.getCouriers(),
  })
  const { data: freightLrs = [] } = useQuery({
    queryKey: ['inventory-freight-all'],
    queryFn: () => inventoryApi.getFreightLedger(),
  })

  const stats = useMemo(() => {
    const totalClaimed = claims.reduce((s, c) => s + Number(c.claim_value_inr || 0), 0)
    const totalRecovered = claims.reduce((s, c) => s + Number(c.recovered_amount_inr || 0), 0)
    const pendingShortfall = claims
      .filter((c) => c.status !== 'Written_Off')
      .reduce((s, c) => s + Number(c.shortfall_inr || 0), 0)
    return {
      openClaims: claims.filter((c) => c.status !== '100_Recovered' && c.status !== 'Written_Off').length,
      totalClaimed,
      totalRecovered,
      pendingShortfall,
    }
  }, [claims])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['inventory-claims'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-scorecard'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-overview'] })
  }

  const showToast = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message })
    if (type === 'success') setTimeout(() => setFeedback(null), 5000)
  }

  const createMutation = useMutation({
    mutationFn: inventoryApi.createClaim,
    onSuccess: (c) => {
      invalidate()
      setIsNewOpen(false)
      showToast('success', `Transit loss claim ${c.claim_number} registered (Zero-Shrinkage Governance active).`)
    },
    onError: (e: any) => showToast('error', e?.message || 'Failed to file claim.'),
  })

  const cfoMutation = useMutation({
    mutationFn: ({ id, text }: { id: number; text: string }) => inventoryApi.cfoWriteOffClaim(id, text),
    onSuccess: (c) => {
      invalidate()
      setWriteOffTarget(null)
      showToast('success', `CFO cryptographic signature (${c.cfo_signed_hash?.slice(0, 12)}...) applied to ${c.claim_number}.`)
    },
    onError: (e: any) => showToast('error', e?.response?.data?.message || e?.message || 'CFO authorization rejected.'),
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-3.5 px-4 rounded-lg border border-zinc-200 shadow-2xs">
        <div>
          <h1 className="text-sm font-semibold tracking-tight text-zinc-900 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-700" />
            Transit Loss Governance, CFO Gate &amp; Carrier Scorecards
            <span className="text-[10px] font-mono bg-zinc-100 text-zinc-700 px-1.5 py-0.5 rounded border border-zinc-200">
              FR-10..FR-12
            </span>
          </h1>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Every transit loss must be claimed; zero inventory write-offs permitted without L3 CFO / Executive cryptographic authorization.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setCourierId('')
            setTransporter('')
            setInvoiceRef('')
            setLrNumber('')
            setEquipment('')
            setClaimValue('')
            setRecoveredAmt('')
            setSurveyorNotes('')
            setIsNewOpen(true)
          }}
          className="h-8 text-xs bg-zinc-900 hover:bg-black text-white shrink-0"
        >
          <Plus className="w-3.5 h-3.5 mr-1.5" />
          File Transit Loss Claim
        </Button>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
          className={`flex items-center justify-between px-3 py-2 rounded-md border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="font-bold px-1 cursor-pointer">×</button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3">
            <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Open / Active Claims</p>
            <p className="text-lg font-bold text-amber-700 font-mono mt-0.5">{stats.openClaims}</p>
            <p className="text-[10px] text-zinc-500">{claims.length} total filed</p>
          </CardContent>
        </Card>
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3">
            <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Total Claim Value</p>
            <p className="text-lg font-bold text-zinc-900 font-mono mt-0.5">{sym}{stats.totalClaimed.toLocaleString(loc)}</p>
          </CardContent>
        </Card>
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3">
            <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Recovered Insurance</p>
            <p className="text-lg font-bold text-emerald-700 font-mono mt-0.5">{sym}{stats.totalRecovered.toLocaleString(loc)}</p>
          </CardContent>
        </Card>
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3">
            <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Pending Shortfall</p>
            <p className="text-lg font-bold text-rose-700 font-mono mt-0.5">{sym}{stats.pendingShortfall.toLocaleString(loc)}</p>
            <p className="text-[10px] text-zinc-500">Locked behind CFO Gate</p>
          </CardContent>
        </Card>
      </div>

      {/* FR-10/FR-11 Claims Table */}
      <Card className="border-zinc-200 shadow-2xs">
        <div className="p-3 border-b border-zinc-100 flex items-center justify-between">
          <h2 className="text-xs font-semibold text-zinc-900">Transit Insurance Claims Registry (FR-10 / FR-11)</h2>
          {!isCfoAuthorized && (
            <span className="text-[10px] text-zinc-500 flex items-center gap-1">
              <Lock className="w-3 h-3" /> CFO Write-Off requires Executive / Finance L3 role
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-center text-[11px]">#</TableHead>
                <TableHead className="text-[11px]">Claim # / LR Docket</TableHead>
                <TableHead className="text-[11px]">Transporter &amp; Equipment</TableHead>
                <TableHead className="text-[11px] text-right">Claim / Recovered</TableHead>
                <TableHead className="text-[11px] text-right">Shortfall</TableHead>
                <TableHead className="text-[11px]">Status / Signature</TableHead>
                <TableHead className="text-[11px] text-right">FR-11 Gate</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={7} className="text-center py-8 text-xs text-zinc-500">Loading claims...</TableCell></TableRow>
              ) : claimsPagination.paginatedItems.map((c, idx) => (
                <TableRow key={c.id}>
                  <TableCell className="text-center font-mono text-[11px] text-zinc-400 w-10">
                    {claimsPagination.offset + idx + 1}
                  </TableCell>
                  <TableCell className="text-xs">
                    <div className="font-mono font-semibold text-zinc-900">{c.claim_number}</div>
                    <div className="text-[10px] font-mono text-zinc-500">LR: {c.lr_number} · {c.recovery_days}d</div>
                  </TableCell>
                  <TableCell className="text-xs">
                    <div className="font-medium text-zinc-900">{c.transporter_name}</div>
                    <div className="text-[11px] text-zinc-500">{c.damaged_equipment}</div>
                  </TableCell>
                  <TableCell className="text-xs font-mono text-right">
                    <div>{sym}{Number(c.claim_value_inr).toLocaleString(loc)}</div>
                    <div className="text-[10px] text-emerald-700">Rec: {sym}{Number(c.recovered_amount_inr).toLocaleString(loc)}</div>
                  </TableCell>
                  <TableCell className="text-xs font-mono font-bold text-right text-rose-700">
                    {sym}{Number(c.shortfall_inr).toLocaleString(loc)}
                  </TableCell>
                  <TableCell className="text-xs">
                    <span
                      className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-medium ${
                        c.status === '100_Recovered'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : c.status === 'Written_Off'
                          ? 'bg-zinc-100 text-zinc-700 border-zinc-300'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {c.status}
                    </span>
                    {c.cfo_signed_hash && (
                      <div className="text-[9px] font-mono text-zinc-500 mt-0.5">
                        SHA256: {c.cfo_signed_hash.slice(0, 14)}… by {c.cfo_approved_by_name}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {c.shortfall_inr > 0 && c.status !== 'Written_Off' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!isCfoAuthorized}
                        onClick={() => {
                          setWriteOffTarget(c)
                          setCfoJustification('')
                        }}
                        className="h-7 px-2 text-[11px] border-rose-300 text-rose-700 hover:bg-rose-50"
                      >
                        <ShieldCheck className="w-3 h-3 mr-1" /> CFO Write-Off
                      </Button>
                    ) : (
                      <span className="text-[11px] text-zinc-400">Closed</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {claimsPagination.totalItems > 0 && (
          <PaginationControls
            currentPage={claimsPagination.currentPage}
            totalPages={claimsPagination.totalPages}
            totalItems={claimsPagination.totalItems}
            limit={claimsPagination.limit}
            onPageChange={claimsPagination.setPage}
            onLimitChange={claimsPagination.setLimit}
          />
        )}
      </Card>

      {/* FR-12 Carrier Reliability Scorecard */}
      <Card className="border-zinc-200 shadow-2xs">
        <div className="p-3 border-b border-zinc-100 flex items-center gap-2">
          <Award className="w-4 h-4 text-zinc-700" />
          <h2 className="text-xs font-semibold text-zinc-900">
            FR-12 Quarterly Carrier Scorecard (Penalizes &gt;0.5% Damage Rate or &gt;45d Recovery)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-center text-[11px]">#</TableHead>
                <TableHead className="text-[11px]">Carrier Partner</TableHead>
                <TableHead className="text-[11px] text-right">Shipments / Claims</TableHead>
                <TableHead className="text-[11px] text-right">Damage Rate %</TableHead>
                <TableHead className="text-[11px] text-right">Recovery Ratio</TableHead>
                <TableHead className="text-[11px] text-right">Avg Settlement</TableHead>
                <TableHead className="text-[11px]">Renewal Rating</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {scorecardsPagination.paginatedItems.map((sc, idx) => (
                <TableRow key={sc.transporter_name}>
                  <TableCell className="text-center font-mono text-[11px] text-zinc-400 w-10">
                    {scorecardsPagination.offset + idx + 1}
                  </TableCell>
                  <TableCell className="text-xs font-medium text-zinc-900">{sc.transporter_name}</TableCell>
                  <TableCell className="text-xs font-mono text-right">{sc.shipments_count} / {sc.claim_count}</TableCell>
                  <TableCell className="text-xs font-mono text-right">{sc.damage_rate_pct}%</TableCell>
                  <TableCell className="text-xs font-mono text-right">{sc.recovery_pct}%</TableCell>
                  <TableCell className="text-xs font-mono text-right">{sc.avg_recovery_days}d</TableCell>
                  <TableCell>
                    {sc.penalty_flagged ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border bg-rose-50 text-rose-700 border-rose-200 text-[10px] font-medium">
                        <AlertTriangle className="w-3 h-3" /> SLA Penalty Review
                      </span>
                    ) : (
                      <span className="inline-flex px-1.5 py-0.5 rounded border bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-medium">
                        Preferred Tier-1
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {scorecardsPagination.totalItems > 0 && (
          <PaginationControls
            currentPage={scorecardsPagination.currentPage}
            totalPages={scorecardsPagination.totalPages}
            totalItems={scorecardsPagination.totalItems}
            limit={scorecardsPagination.limit}
            onPageChange={scorecardsPagination.setPage}
            onLimitChange={scorecardsPagination.setLimit}
          />
        )}
      </Card>

      {/* Modal: File Transit Claim */}
      <Dialog open={isNewOpen} onClose={() => setIsNewOpen(false)} maxWidth="max-w-md" ariaLabel="File transit claim">
        <DialogHeader>
          <DialogTitle>File Transit Loss / Damage Claim (FR-10)</DialogTitle>
          <DialogDescription>Every loss or shortage must be formally claimed against the carrier.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            createMutation.mutate({
              lr_number: lrNumber,
              courier_id: courierId ? Number(courierId) : undefined,
              transporter_name: transporter,
              invoice_number: invoiceRef || undefined,
              damaged_equipment: equipment,
              claim_value_inr: parseFloat(claimValue) || 0,
              recovered_amount_inr: parseFloat(recoveredAmt) || 0,
              surveyor_notes: surveyorNotes || undefined,
            })
          }}
          className="space-y-3 py-2"
        >
          {freightLrs.length > 0 && (
            <div>
              <Label htmlFor={`${baseId}-picklr`} className="text-xs">Select Existing LR from Database (Optional)</Label>
              <Select
                id={`${baseId}-picklr`}
                value=""
                onChange={(e) => {
                  const found = freightLrs.find((f) => f.lr_number === e.target.value)
                  if (found) {
                    setLrNumber(found.lr_number)
                    if (found.courier_id) setCourierId(String(found.courier_id))
                    setTransporter(found.courier_name)
                    if (found.linked_invoices?.[0]?.invoice_number) {
                      setInvoiceRef(found.linked_invoices[0].invoice_number)
                    }
                  }
                }}
                className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1 bg-zinc-50"
              >
                <option value="">-- Autofill from Freight Ledger LR --</option>
                {freightLrs.map((f) => (
                  <option key={f.id} value={f.lr_number}>
                    {f.lr_number} — {f.courier_name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-clmlr`} className="text-xs">LR Docket # *</Label>
              <Input id={`${baseId}-clmlr`} value={lrNumber} onChange={(e) => setLrNumber(e.target.value.toUpperCase())} placeholder="Enter LR / AWB number" className="h-8 text-xs font-mono mt-1" required />
            </div>
            <div>
              <Label htmlFor={`${baseId}-clmtrans`} className="text-xs">Transporter (Couriers Master) *</Label>
              <Select
                id={`${baseId}-clmtrans`}
                value={courierId}
                onChange={(e) => {
                  const cid = e.target.value
                  setCourierId(cid)
                  const c = couriers.find((item) => String(item.id) === cid)
                  setTransporter(c?.name || '')
                }}
                className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1"
                required={!transporter}
              >
                <option value="">-- Select Carrier --</option>
                {couriers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor={`${baseId}-clmeq`} className="text-xs">Damaged Equipment Details *</Label>
            <Input id={`${baseId}-clmeq`} value={equipment} onChange={(e) => setEquipment(e.target.value)} placeholder="Describe damaged equipment & severity" className="h-8 text-xs mt-1" required />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label htmlFor={`${baseId}-clminv`} className="text-xs">Invoice #</Label>
              <Input id={`${baseId}-clminv`} value={invoiceRef} onChange={(e) => setInvoiceRef(e.target.value)} placeholder="Linked invoice" className="h-8 text-xs font-mono mt-1" />
            </div>
            <div>
              <Label htmlFor={`${baseId}-clmval`} className="text-xs">Claim Value ({sym}) *</Label>
              <Input id={`${baseId}-clmval`} type="number" min="1" value={claimValue} onChange={(e) => setClaimValue(e.target.value)} placeholder="0" className="h-8 text-xs mt-1" required />
            </div>
            <div>
              <Label htmlFor={`${baseId}-clmrec`} className="text-xs">Recovered ({sym})</Label>
              <Input id={`${baseId}-clmrec`} type="number" min="0" value={recoveredAmt} onChange={(e) => setRecoveredAmt(e.target.value)} placeholder="0" className="h-8 text-xs mt-1" />
            </div>
          </div>
          <div>
            <Label htmlFor={`${baseId}-clmnote`} className="text-xs">Surveyor / Damage Report Notes</Label>
            <textarea id={`${baseId}-clmnote`} rows={2} value={surveyorNotes} onChange={(e) => setSurveyorNotes(e.target.value)} placeholder="Enter surveyor findings or claim remarks" className="w-full text-xs p-2 rounded-md border border-zinc-200 mt-1 resize-none" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsNewOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createMutation.isPending}>Register Claim</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Modal: FR-11 Strict CFO Write-Off Gate */}
      <Dialog open={Boolean(writeOffTarget)} onClose={() => setWriteOffTarget(null)} maxWidth="max-w-md" ariaLabel="CFO Write-Off Authorization">
        <DialogHeader>
          <DialogTitle>CFO Transit Loss Write-Off Authorization (FR-11)</DialogTitle>
          <DialogDescription>Prohibits silent inventory shrinkage. Permanently logged with SHA-256 signature in Corporate Audit Register.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!writeOffTarget) return
            cfoMutation.mutate({ id: writeOffTarget.id, text: cfoJustification })
          }}
          className="space-y-3 py-2"
        >
          <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-rose-900 text-xs">
            <strong>Claim {writeOffTarget?.claim_number}</strong> — Unrecovered Shortfall:{' '}
            <strong className="font-mono">{sym}{Number(writeOffTarget?.shortfall_inr || 0).toLocaleString(loc)}</strong>
          </div>
          <div>
            <Label htmlFor={`${baseId}-cfojust`} className="text-xs">Mandatory CFO Written Justification (min 10 chars) *</Label>
            <textarea
              id={`${baseId}-cfojust`}
              rows={3}
              required
              minLength={10}
              value={cfoJustification}
              onChange={(e) => setCfoJustification(e.target.value)}
              placeholder="Enter signed CFO write-off justification"
              className="w-full text-xs p-2 rounded-md border border-zinc-200 mt-1 resize-none"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setWriteOffTarget(null)}>Cancel</Button>
            <Button type="submit" disabled={cfoMutation.isPending} className="bg-rose-600 hover:bg-rose-700 text-white">
              Authorize &amp; Sign Write-Off
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  )
}
