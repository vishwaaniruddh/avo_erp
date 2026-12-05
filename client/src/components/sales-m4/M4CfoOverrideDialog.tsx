import { useId, useState } from 'react'
import { KeyRound, ShieldAlert } from 'lucide-react'
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { formatCurrency } from '@/lib/utils'
import type { Order } from '@/types'

interface M4CfoOverrideDialogProps {
  order: Order | null
  isPending: boolean
  errorMessage?: string | null
  onClose: () => void
  onSubmit: (orderId: number, reason: string) => void
}

export function M4CfoOverrideDialog({
  order,
  isPending,
  errorMessage,
  onClose,
  onSubmit,
}: M4CfoOverrideDialogProps) {
  const inputId = useId()
  const errId = useId()
  const [reason, setReason] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault()
    if (!order) return
    const trimmed = reason.trim()
    if (trimmed.length < 10) {
      setLocalError('Audit justification must be at least 10 characters.')
      return
    }
    setLocalError(null)
    onSubmit(order.id, trimmed)
  }

  const combinedError = localError || errorMessage || null

  return (
    <Dialog open={!!order} onClose={onClose} maxWidth="max-w-lg">
      <form onSubmit={handleConfirm} noValidate>
        <DialogHeader>
          <div className="flex items-center gap-2 text-rose-700">
            <KeyRound className="w-5 h-5" />
            <DialogTitle>CFO Cryptographic Credit &amp; Gate Override</DialogTitle>
          </div>
          <DialogDescription>
            Order <span className="font-mono font-bold text-slate-900">{order?.order_number}</span>{' '}
            for <span className="font-semibold text-slate-900">{order?.customer_name}</span>
          </DialogDescription>
        </DialogHeader>

        {order && (
          <div className="space-y-3 py-3 text-xs">
            <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 space-y-1.5 text-rose-900">
              <div className="flex items-center gap-1.5 font-bold">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  Hold Trigger:{' '}
                  {order.hold_reason || order.credit_check_status || 'Credit / EPC Gate Hold'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                <div>
                  <span className="text-rose-700">Order Value:</span>{' '}
                  <span className="font-bold">{formatCurrency(order.grand_total)}</span>
                </div>
                <div>
                  <span className="text-rose-700">Credit Limit:</span>{' '}
                  <span className="font-bold">{formatCurrency(order.credit_limit_snapshot || 0)}</span>
                </div>
                <div>
                  <span className="text-rose-700">Outstanding:</span>{' '}
                  <span className="font-bold">{formatCurrency(order.outstanding_snapshot || 0)}</span>
                </div>
                <div>
                  <span className="text-rose-700">Overdue Unpaid:</span>{' '}
                  <span className="font-bold">{formatCurrency(order.overdue_amount_snapshot || 0)}</span>
                </div>
              </div>
            </div>

            {order.is_solar_epc ? (
              <div className="rounded border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                <strong>Solar EPC Sign-off (SO-09):</strong> Confirming this override also records
                executive CFO sign-off for custom EPC milestone billing terms.
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor={inputId}>
                CFO Audit Justification <span className="text-rose-600">*</span>
              </Label>
              <textarea
                id={inputId}
                rows={3}
                required
                aria-invalid={!!combinedError}
                aria-describedby={combinedError ? errId : undefined}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value)
                  if (localError && e.target.value.trim().length >= 10) {
                    setLocalError(null)
                  }
                }}
                placeholder="e.g., Post-dated LC received from buyer finance head; partial RTGS ₹4.5L verified by treasury..."
                className="w-full px-1.5 py-1.5 text-xs focus:outline-none focus:border-slate-900"
              />
              {combinedError && (
                <p id={errId} role="status" className="text-[11px] font-medium text-rose-600">
                  {combinedError}
                </p>
              )}
              <p className="text-[11px] text-slate-500">
                Submitting generates an immutable SHA-256 signature, closes active hold SLA days, commits inventory allocation, and pushes the voucher XML to Tally Outbox.
              </p>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            className="bg-rose-700 hover:bg-rose-800 text-white"
            isLoading={isPending}
          >
            Sign SHA-256 Override &amp; Release SO
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
