import { useId, useState } from 'react'
import { PauseCircle, PlayCircle } from 'lucide-react'
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import type { Order } from '@/types'

import { Select } from '@/components/ui/searchable-select'
interface M4PlaceHoldDialogProps {
  mode: 'place' | 'release' | null
  order: Order | null
  isPending: boolean
  errorMessage?: string | null
  onClose: () => void
  onSubmitPlace: (orderId: number, holdReason: string, holdNotes: string) => void
  onSubmitRelease: (orderId: number, customerPoNumber: string, notes: string) => void
}

export function M4PlaceHoldDialog({
  mode,
  order,
  isPending,
  errorMessage,
  onClose,
  onSubmitPlace,
  onSubmitRelease,
}: M4PlaceHoldDialogProps) {
  const reasonId = useId()
  const notesId = useId()
  const poId = useId()
  const [holdReason, setHoldReason] = useState('PO_Revision')
  const [notes, setNotes] = useState('')
  const [updatedPo, setUpdatedPo] = useState(order?.customer_po_number || '')

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!order || !mode) return
    if (mode === 'place') {
      onSubmitPlace(order.id, holdReason, notes)
    } else {
      onSubmitRelease(order.id, updatedPo || order.customer_po_number || '', notes)
    }
  }

  return (
    <Dialog open={!!mode && !!order} onClose={onClose} maxWidth="max-w-md">
      <form onSubmit={handleSubmit} noValidate>
        <DialogHeader>
          <div className="flex items-center gap-2 text-slate-900">
            {mode === 'place' ? (
              <PauseCircle className="w-5 h-5 text-amber-600" />
            ) : (
              <PlayCircle className="w-5 h-5 text-emerald-600" />
            )}
            <DialogTitle>
              {mode === 'place'
                ? 'Place Order on SLA Hold (SO-12)'
                : 'Release SLA Hold & Resume Order (SO-12)'}
            </DialogTitle>
          </div>
          <DialogDescription>
            Order <span className="font-mono font-bold text-slate-900">{order?.order_number}</span>{' '}
            — Gross Age vs Hold Days automatically deduct paused SLA time.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-3 text-xs">
          {mode === 'place' ? (
            <>
              <div className="space-y-1">
                <Label htmlFor={reasonId}>Hold Reason Category</Label>
                <Select
                  id={reasonId}
                  value={holdReason}
                  onChange={(e) => setHoldReason(e.target.value)}
                  className="w-full h-8 text-xs border-b border-zinc-300 bg-transparent focus:outline-none focus:border-zinc-900"
                >
                  <option value="PO_Revision">PO Amendment / Revision Requested</option>
                  <option value="Site_Not_Ready">Customer Site Not Ready</option>
                  <option value="Customer_Request">Buyer Requested Dispatch Deferral</option>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor={notesId}>Hold Justification Notes</Label>
                <textarea
                  id={notesId}
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Describe PO amendment or buyer hold instruction..."
                  className="w-full px-1 py-1.5 text-xs focus:outline-none focus:border-zinc-900"
                />
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <Label htmlFor={poId}>Verified Customer PO # (optional revision update)</Label>
                <Input
                  id={poId}
                  value={updatedPo || order?.customer_po_number || ''}
                  onChange={(e) => setUpdatedPo(e.target.value)}
                  placeholder="Revised PO reference number..."
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={notesId}>Release Remarks</Label>
                <textarea
                  id={notesId}
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Confirm amended PO received / site clearance verified..."
                  className="w-full px-1 py-1.5 text-xs focus:outline-none focus:border-zinc-900"
                />
              </div>
            </>
          )}

          {errorMessage && (
            <p role="status" className="text-[11px] font-medium text-rose-600 bg-rose-50 border border-rose-200 rounded p-2">
              {errorMessage}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isPending}>
            {mode === 'place' ? 'Start SLA Hold Timer' : 'Close Hold & Re-Evaluate Gate'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
