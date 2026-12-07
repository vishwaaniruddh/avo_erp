import { useId, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  FileText,
  Search,
  CheckCircle2,
  Printer,
  ShieldCheck,
  CreditCard,
  AlertCircle,
  Receipt,
} from 'lucide-react'
import { invoiceApi } from '@/api/services'
import { useAuthStore } from '@/store/authStore'
import { useSiteSettingsStore } from '@/store/siteSettingsStore'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PaginationControls } from '@/components/ui/pagination'
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { formatCurrency, formatDate } from '@/lib/utils'
import type { Invoice, PaginatedResult } from '@/types'

import { Select } from '@/components/ui/searchable-select'
const PAYMENT_METHODS = [
  { value: 'NEFT', label: 'NEFT Bank Transfer', refLabel: 'UTR / Bank Reference #' },
  { value: 'RTGS', label: 'RTGS High-Value Transfer', refLabel: 'UTR Reference #' },
  { value: 'IMPS', label: 'IMPS Instant Transfer', refLabel: 'IMPS RRN / Ref #' },
  { value: 'UPI', label: 'UPI Corporate Collection', refLabel: 'UPI Transaction ID' },
  { value: 'CHEQUE', label: 'Cheque / Demand Draft (DD)', refLabel: 'Cheque / DD No. & Bank' },
  { value: 'CASH', label: 'Cash Receipt', refLabel: 'Cash Voucher # (optional)' },
  { value: 'CARD', label: 'Credit / Debit Card', refLabel: 'Card Approval / Auth Code' },
  { value: 'TDS_ADJUSTMENT', label: 'TDS / Credit Note Adjustment', refLabel: 'Certificate / CN Ref #' },
]

export function Invoices() {
  const queryClient = useQueryClient()
  const baseId = useId()
  const { user, canGenerateInvoices } = useAuthStore()
  const siteSettings = useSiteSettingsStore((s) => s.settings)
  const currencySymbol = siteSettings.currency_symbol || '₹'
  const companyInitials = (siteSettings.company_name || siteSettings.site_title || 'AV')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  const canRecordPayment =
    ['admin', 'manager', 'accountant'].includes(user?.role || '') ||
    ['Finance', 'Executive', 'Admin'].includes(user?.role_type || '') ||
    canGenerateInvoices()

  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(10)
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')

  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null)
  const [payTarget, setPayTarget] = useState<Invoice | null>(null)
  const [payMode, setPayMode] = useState<'FULL' | 'PARTIAL'>('FULL')
  const [payAmount, setPayAmount] = useState<string>('')
  const [payMethod, setPayMethod] = useState<string>('NEFT')
  const [payRef, setPayRef] = useState<string>('')
  const [payDate, setPayDate] = useState<string>(() => new Date().toISOString().slice(0, 10))
  const [payNotes, setPayNotes] = useState<string>('')
  const [payFormError, setPayFormError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Fetch paginated invoices
  const { data, isLoading } = useQuery({
    queryKey: ['invoices', page, limit, status, search],
    queryFn: () => invoiceApi.getAll({ page, limit, status, search }) as Promise<PaginatedResult<Invoice>>,
  })

  const openPayModal = (invoice: Invoice) => {
    const paid = Number(invoice.paid_amount ?? (invoice.status === 'paid' ? invoice.total_amount : 0))
    const remaining = Math.max(0, Number(invoice.balance_due ?? (Number(invoice.total_amount) - paid)))
    setPayTarget({ ...invoice, paid_amount: paid, balance_due: remaining })
    setPayMode('FULL')
    setPayAmount(remaining.toFixed(2))
    setPayMethod('NEFT')
    setPayRef('')
    setPayDate(new Date().toISOString().slice(0, 10))
    setPayNotes('')
    setPayFormError(null)
  }

  // Record invoice payment (partial or full)
  const payMutation = useMutation({
    mutationFn: (payload: {
      id: number
      amount: number
      payment_method: string
      reference_number: string
      payment_date: string
      notes: string
    }) =>
      invoiceApi.pay(payload.id, {
        amount: payload.amount,
        payment_method: payload.payment_method,
        reference_number: payload.reference_number,
        payment_date: payload.payment_date,
        notes: payload.notes,
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] })
      queryClient.invalidateQueries({ queryKey: ['customers'] })
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] })
      setPayTarget(null)
      if (selectedInvoice?.id === updated.id) {
        setSelectedInvoice(updated)
      }
      setFeedback({
        type: 'success',
        message:
          updated.status === 'paid'
            ? `Invoice ${updated.invoice_number} is now fully PAID!`
            : `Partial payment recorded on ${updated.invoice_number}. Remaining due: ${formatCurrency(updated.balance_due ?? 0)}`,
      })
      setTimeout(() => setFeedback(null), 5000)
    },
    onError: (err: any) => {
      setPayFormError(err?.response?.data?.message || err?.message || 'Payment update failed')
    },
  })

  const handlePaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!payTarget) return
    setPayFormError(null)

    const balanceDue = Math.max(0, Number(payTarget.balance_due ?? payTarget.total_amount))
    const amt = payMode === 'FULL' ? balanceDue : Number(payAmount)

    if (!Number.isFinite(amt) || amt <= 0) {
      setPayFormError('Enter a valid payment amount greater than zero.')
      return
    }
    if (amt > balanceDue + 0.01) {
      setPayFormError(`Payment amount exceeds balance due (${formatCurrency(balanceDue)}).`)
      return
    }
    if (payMethod !== 'CASH' && !payRef.trim()) {
      setPayFormError('Please enter the UTR / Cheque / Transaction Reference number.')
      return
    }

    payMutation.mutate({
      id: payTarget.id,
      amount: Number(amt.toFixed(2)),
      payment_method: payMethod,
      reference_number: payRef.trim(),
      payment_date: payDate,
      notes: payNotes.trim(),
    })
  }

  const handlePrint = () => {
    window.print()
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Authoritative Invoices & Billing</h1>
          <p className="text-sm text-slate-500">
            Immutable financial documents generated and authoritatively stamped by the PHP core
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-lg text-xs flex items-center ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 mr-2 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 mr-2 shrink-0" />
          )}
          {feedback.message}
        </div>
      )}

      {/* Filter Toolbar */}
      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row gap-4 items-center justify-between">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
            <Input
              type="text"
              placeholder="Search by Invoice #, Customer, or Reference..."
              className="pl-9"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
            />
          </div>

          <div className="flex items-center space-x-2">
            <span className="text-xs text-slate-500 font-medium">Status:</span>
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value)
                setPage(1)
              }}
              className="text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium"
            >
              <option value="">All Invoices</option>
              <option value="unpaid">Unpaid</option>
              <option value="partially_paid">Partially Paid</option>
              <option value="paid">Paid</option>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Invoices Table */}
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-center">#</TableHead>
                <TableHead>Invoice #</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Subtotal</TableHead>
                <TableHead>Tax Amount</TableHead>
                <TableHead>Total Amount</TableHead>
                <TableHead>Paid / Balance</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Due Date</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-32 text-center text-slate-500">
                    Loading invoices...
                  </TableCell>
                </TableRow>
              ) : !data || data.data.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-32 text-center text-slate-500">
                    No invoices generated yet.
                  </TableCell>
                </TableRow>
              ) : (
                data.data.map((invoice, idx) => {
                  const paidAmt = Number(invoice.paid_amount ?? (invoice.status === 'paid' ? invoice.total_amount : 0))
                  const balDue = Math.max(0, Number(invoice.balance_due ?? (Number(invoice.total_amount) - paidAmt)))
                  return (
                  <TableRow key={invoice.id}>
                    <TableCell className="text-center font-mono text-xs text-slate-400 w-10">
                      {(data.pagination.page - 1) * data.pagination.limit + idx + 1}
                    </TableCell>
                    <TableCell className="font-mono text-xs font-bold text-blue-600">
                      {invoice.invoice_number}
                    </TableCell>
                    <TableCell className="font-medium text-slate-900">{invoice.customer_name}</TableCell>
                    <TableCell className="text-slate-600">{formatCurrency(invoice.subtotal)}</TableCell>
                    <TableCell className="text-slate-600 font-medium">{formatCurrency(invoice.tax_amount)}</TableCell>
                    <TableCell className="font-bold text-slate-900">
                      {formatCurrency(invoice.total_amount)}
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-mono font-semibold text-emerald-700">
                        Paid: {formatCurrency(paidAmt)}
                      </div>
                      <div className={`font-mono text-[11px] ${balDue > 0 ? 'text-amber-700 font-medium' : 'text-slate-400'}`}>
                        Due: {formatCurrency(balDue)}
                      </div>
                      {invoice.last_payment_method && (
                        <div className="text-[10px] text-slate-400 truncate max-w-[140px]">
                          {invoice.last_payment_method}{invoice.last_payment_reference ? ` · ${invoice.last_payment_reference}` : ''}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          invoice.status === 'paid'
                            ? 'success'
                            : invoice.status === 'partially_paid'
                            ? 'info'
                            : 'warning'
                        }
                      >
                        {invoice.status.replace('_', ' ').toUpperCase()}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-slate-500">{invoice.due_date}</TableCell>
                    <TableCell className="text-right space-x-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          const full = await invoiceApi.getById(invoice.id)
                          setSelectedInvoice(full)
                        }}
                      >
                        <FileText className="w-3.5 h-3.5 mr-1" />
                        View / Print
                      </Button>
                      {invoice.status !== 'paid' && canRecordPayment && (
                        <Button
                          variant="success"
                          size="sm"
                          onClick={() => openPayModal(invoice)}
                        >
                          <CreditCard className="w-3.5 h-3.5 mr-1" />
                          {invoice.status === 'partially_paid' ? 'Collect Balance' : 'Record Payment'}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>

          {data && (
            <PaginationControls
              currentPage={data.pagination.page}
              totalPages={data.pagination.total_pages}
              totalItems={data.pagination.total}
              limit={data.pagination.limit}
              onPageChange={setPage}
              onLimitChange={(l) => {
                setLimit(l)
                setPage(1)
              }}
            />
          )}
        </CardContent>
      </Card>

      {/* Authoritative Invoice View / Print Modal */}
      <Dialog open={!!selectedInvoice} onClose={() => setSelectedInvoice(null)} maxWidth="max-w-3xl">
        <div id="authoritative-invoice" className="p-2 space-y-6">
          {/* Header */}
          <div className="flex justify-between items-start border-b border-slate-200 pb-6">
            <div className="space-y-1">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold">
                  {companyInitials}
                </div>
                <h2 className="text-xl font-bold text-slate-900">
                  {siteSettings.company_name || siteSettings.site_title || 'AVO ERP'}
                </h2>
              </div>
              {siteSettings.company_address && (
                <p className="text-xs text-slate-500">{siteSettings.company_address}</p>
              )}
              <p className="text-xs text-slate-500">
                {siteSettings.tax_id_value ? `${siteSettings.tax_id_label || 'Tax ID'}: ${siteSettings.tax_id_value}` : ''}
                {siteSettings.tax_id_value && siteSettings.company_email ? ' | ' : ''}
                {siteSettings.company_email || ''}
              </p>
            </div>
            <div className="text-right space-y-1">
              <h3 className="text-2xl font-extrabold text-blue-700 tracking-tight">INVOICE</h3>
              <p className="font-mono text-sm font-bold text-slate-900">{selectedInvoice?.invoice_number}</p>
              <Badge
                variant={
                  selectedInvoice?.status === 'paid'
                    ? 'success'
                    : selectedInvoice?.status === 'partially_paid'
                    ? 'info'
                    : 'warning'
                }
              >
                {selectedInvoice?.status.replace('_', ' ').toUpperCase()}
              </Badge>
            </div>
          </div>

          {/* Billing & Order details */}
          <div className="grid grid-cols-2 gap-6 text-xs">
            <div>
              <p className="font-bold text-slate-400 uppercase tracking-wider mb-1">Billed To:</p>
              <p className="font-bold text-sm text-slate-900">{selectedInvoice?.customer_name}</p>
              {selectedInvoice?.customer?.company && (
                <p className="text-slate-600">{selectedInvoice.customer.company}</p>
              )}
              {(selectedInvoice?.billing_address || selectedInvoice?.customer?.address) && (
                <p className="text-slate-500">
                  {selectedInvoice?.billing_address || selectedInvoice?.customer?.address}
                </p>
              )}
              {(selectedInvoice?.customer_tax_id || selectedInvoice?.customer?.tax_number) && (
                <p className="text-slate-500 font-mono mt-1">
                  Tax ID: {selectedInvoice?.customer_tax_id || selectedInvoice?.customer?.tax_number}
                </p>
              )}
            </div>

            <div className="text-right space-y-1">
              <p>
                <span className="text-slate-400 font-semibold">Invoice Date:</span>{' '}
                <span className="font-medium text-slate-900">{selectedInvoice && formatDate(selectedInvoice.issued_at)}</span>
              </p>
              <p>
                <span className="text-slate-400 font-semibold">Payment Due:</span>{' '}
                <span className="font-bold text-slate-900">{selectedInvoice?.due_date}</span>
              </p>
              {selectedInvoice?.payment_terms && (
                <p>
                  <span className="text-slate-400 font-semibold">Payment Terms:</span>{' '}
                  <span className="font-medium text-slate-800">{selectedInvoice.payment_terms}</span>
                </p>
              )}
              {selectedInvoice?.po_reference && (
                <p>
                  <span className="text-slate-400 font-semibold">Buyer PO / Ref:</span>{' '}
                  <span className="font-mono font-medium text-slate-800">{selectedInvoice.po_reference}</span>
                </p>
              )}
              <p>
                <span className="text-slate-400 font-semibold">Order Reference:</span>{' '}
                <span className="font-mono font-medium text-blue-600">{selectedInvoice?.order?.order_number}</span>
              </p>
            </div>
          </div>

          {/* Items Table */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 text-center">#</TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Unit Price</TableHead>
                  <TableHead className="text-right">Tax Rate</TableHead>
                  <TableHead className="text-right">Tax Amount</TableHead>
                  <TableHead className="text-right">Total Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(selectedInvoice?.items && selectedInvoice.items.length > 0
                  ? selectedInvoice.items
                  : selectedInvoice?.order?.items || []
                ).map((item, idx) => (
                  <TableRow key={idx}>
                    <TableCell className="text-center font-mono text-xs text-slate-400 w-10">
                      {idx + 1}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{item.sku}</TableCell>
                    <TableCell className="font-medium">{item.product_name}</TableCell>
                    <TableCell className="text-right">{item.quantity}</TableCell>
                    <TableCell className="text-right">{formatCurrency(item.unit_price)}</TableCell>
                    <TableCell className="text-right">{item.tax_rate}%</TableCell>
                    <TableCell className="text-right">{formatCurrency(item.tax_amount)}</TableCell>
                    <TableCell className="text-right font-bold">{formatCurrency(item.line_total)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Totals & Authoritative Checksum */}
          <div className="flex flex-col sm:flex-row justify-between items-end gap-4 pt-2">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1 w-full sm:w-96">
              <div className="flex items-center text-slate-700 font-semibold">
                <ShieldCheck className="w-4 h-4 mr-1 text-emerald-600" />
                PHP Authoritative Cryptographic Checksum:
              </div>
              <p className="font-mono text-[10px] text-slate-500 break-all bg-white p-1.5 rounded border border-slate-200">
                {selectedInvoice?.checksum}
              </p>
              <p className="text-[10px] text-slate-400 italic">
                Verified tamper-proof digital invoice authority.
              </p>
            </div>

            <div className="w-full sm:w-64 space-y-2 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal:</span>
                <span className="font-medium">{selectedInvoice && formatCurrency(selectedInvoice.subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Final Calculated Tax:</span>
                <span className="font-medium">{selectedInvoice && formatCurrency(selectedInvoice.tax_amount)}</span>
              </div>
              {Number(selectedInvoice?.discount_amount || 0) > 0 && (
                <div className="flex justify-between text-xs text-emerald-700">
                  <span>Discount Applied (-):</span>
                  <span className="font-mono">-{formatCurrency(Number(selectedInvoice?.discount_amount || 0))}</span>
                </div>
              )}
              {Number(selectedInvoice?.additional_charges || 0) > 0 && (
                <div className="flex justify-between text-xs text-slate-700">
                  <span>Freight / Extra Charges (+):</span>
                  <span className="font-mono">+{formatCurrency(Number(selectedInvoice?.additional_charges || 0))}</span>
                </div>
              )}
              <div className="flex justify-between text-lg font-bold text-slate-900 border-t border-slate-300 pt-2">
                <span>Invoice Total:</span>
                <span className="text-blue-700">{selectedInvoice && formatCurrency(selectedInvoice.total_amount)}</span>
              </div>
              <div className="flex justify-between text-xs text-emerald-700 font-semibold">
                <span>Paid to Date:</span>
                <span>{selectedInvoice && formatCurrency(selectedInvoice.paid_amount ?? 0)}</span>
              </div>
              <div className="flex justify-between text-xs text-amber-700 font-bold border-t border-slate-200 pt-1">
                <span>Balance Due:</span>
                <span>{selectedInvoice && formatCurrency(selectedInvoice.balance_due ?? selectedInvoice.total_amount)}</span>
              </div>
            </div>
          </div>

          {/* Payment Receipts Ledger */}
          <div className="border-t border-slate-200 pt-4 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wider">
              <Receipt className="w-3.5 h-3.5 text-emerald-600" />
              Payment Receipts &amp; Collection Ledger ({selectedInvoice?.payments?.length || 0})
            </div>
            {selectedInvoice?.payments && selectedInvoice.payments.length > 0 ? (
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10 text-center text-[11px]">#</TableHead>
                      <TableHead className="text-[11px]">Receipt #</TableHead>
                      <TableHead className="text-[11px]">Date</TableHead>
                      <TableHead className="text-[11px]">Type</TableHead>
                      <TableHead className="text-[11px]">Method &amp; Reference</TableHead>
                      <TableHead className="text-[11px] text-right">Amount</TableHead>
                      <TableHead className="text-[11px]">Notes / By</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selectedInvoice.payments.map((p, idx) => (
                      <TableRow key={p.id}>
                        <TableCell className="text-center font-mono text-xs text-slate-400 w-10">{idx + 1}</TableCell>
                        <TableCell className="font-mono text-xs font-semibold text-slate-900">{p.receipt_number}</TableCell>
                        <TableCell className="text-xs text-slate-600">{p.payment_date}</TableCell>
                        <TableCell>
                          <Badge variant={p.payment_type === 'PARTIAL' ? 'info' : 'success'}>
                            {p.payment_type}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">
                          <div className="font-medium text-slate-900">{p.payment_method}</div>
                          {p.reference_number && (
                            <div className="font-mono text-[10px] text-slate-500">{p.reference_number}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs font-mono font-bold text-emerald-700 text-right">
                          {formatCurrency(p.amount)}
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">
                          <div>{p.notes || '—'}</div>
                          <div className="text-[10px] text-slate-400">By {p.recorded_by_name}</div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <p className="text-xs text-slate-400 italic">No payments recorded yet on this invoice.</p>
            )}
          </div>
        </div>

        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={() => setSelectedInvoice(null)}>
            Close
          </Button>
          <Button variant="secondary" onClick={handlePrint}>
            <Printer className="w-4 h-4 mr-1.5" />
            Print / Save PDF
          </Button>
          {selectedInvoice?.status !== 'paid' && canRecordPayment && (
            <Button
              variant="success"
              onClick={() => selectedInvoice && openPayModal(selectedInvoice)}
            >
              <CreditCard className="w-4 h-4 mr-1.5" />
              {selectedInvoice?.status === 'partially_paid' ? 'Collect Remaining Balance' : 'Record Payment'}
            </Button>
          )}
        </DialogFooter>
      </Dialog>

      {/* Record Payment Modal (Partial or Full Settlement + Method / UTR / Notes) */}
      <Dialog open={!!payTarget} onClose={() => setPayTarget(null)} maxWidth="max-w-lg" ariaLabel="Record invoice payment">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <CreditCard className="w-4 h-4 text-emerald-600" />
            Record Payment — {payTarget?.invoice_number}
          </DialogTitle>
          <DialogDescription>
            Supports full settlement or partial installment receipts with payment method, UTR/Cheque reference, and collection notes.
          </DialogDescription>
        </DialogHeader>

        {payTarget && (
          <form onSubmit={handlePaymentSubmit} className="space-y-4 py-3">
            {/* Balance Banner */}
            <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs">
              <div>
                <div className="text-slate-500">Invoice Total</div>
                <div className="font-mono font-bold text-slate-900 mt-0.5">{formatCurrency(payTarget.total_amount)}</div>
              </div>
              <div>
                <div className="text-slate-500">Paid So Far</div>
                <div className="font-mono font-bold text-emerald-700 mt-0.5">{formatCurrency(payTarget.paid_amount ?? 0)}</div>
              </div>
              <div>
                <div className="text-slate-500">Balance Due</div>
                <div className="font-mono font-bold text-amber-700 mt-0.5">{formatCurrency(payTarget.balance_due ?? payTarget.total_amount)}</div>
              </div>
            </div>

            {/* Full vs Partial Toggle */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Settlement Type</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const bal = Math.max(0, Number(payTarget.balance_due ?? payTarget.total_amount))
                    setPayMode('FULL')
                    setPayAmount(bal.toFixed(2))
                  }}
                  className={`px-3 py-2 rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
                    payMode === 'FULL'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Full Balance ({formatCurrency(payTarget.balance_due ?? payTarget.total_amount)})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPayMode('PARTIAL')
                    const bal = Math.max(0, Number(payTarget.balance_due ?? payTarget.total_amount))
                    setPayAmount((bal / 2).toFixed(2))
                  }}
                  className={`px-3 py-2 rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
                    payMode === 'PARTIAL'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Partial Payment / Installment
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor={`${baseId}-amt`} className="text-xs font-semibold">
                  Amount Received ({currencySymbol}) *
                </Label>
                <Input
                  id={`${baseId}-amt`}
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={payTarget.balance_due ?? payTarget.total_amount}
                  readOnly={payMode === 'FULL'}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className={`mt-1 h-8 text-xs font-mono ${payMode === 'FULL' ? 'bg-slate-100' : ''}`}
                  required
                />
                {payMode === 'PARTIAL' && (
                  <p className="text-[10px] text-amber-700 mt-1 font-mono">
                    Remaining due after receipt:{' '}
                    {formatCurrency(Math.max(0, Number(payTarget.balance_due ?? payTarget.total_amount) - (Number(payAmount) || 0)))}
                  </p>
                )}
              </div>

              <div>
                <Label htmlFor={`${baseId}-date`} className="text-xs font-semibold">
                  Payment Date *
                </Label>
                <Input
                  id={`${baseId}-date`}
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="mt-1 h-8 text-xs font-mono"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor={`${baseId}-method`} className="text-xs font-semibold">
                  Payment Method *
                </Label>
                <Select
                  id={`${baseId}-method`}
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="mt-1 h-8 w-full px-2.5 text-xs rounded-md border border-slate-200 bg-white"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <Label htmlFor={`${baseId}-ref`} className="text-xs font-semibold">
                  {PAYMENT_METHODS.find((m) => m.value === payMethod)?.refLabel || 'Reference #'} {payMethod !== 'CASH' ? '*' : ''}
                </Label>
                <Input
                  id={`${baseId}-ref`}
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder={payMethod === 'CHEQUE' ? 'e.g. CHQ-448102 HDFC' : 'e.g. UTR31940288123'}
                  className="mt-1 h-8 text-xs font-mono"
                  required={payMethod !== 'CASH'}
                />
              </div>
            </div>

            <div>
              <Label htmlFor={`${baseId}-notes`} className="text-xs font-semibold">
                Payment Notes / Collection Remarks
              </Label>
              <textarea
                id={`${baseId}-notes`}
                rows={2}
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="e.g. Advance milestone tranche received / TDS 2% deducted / Bank confirmation..."
                className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            {payFormError && (
              <div className="p-2.5 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{payFormError}</span>
              </div>
            )}

            <DialogFooter className="pt-2 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={() => setPayTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="success" isLoading={payMutation.isPending}>
                <CheckCircle2 className="w-4 h-4 mr-1.5" />
                {payMode === 'PARTIAL' ? 'Record Partial Payment' : 'Confirm Full Settlement'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </Dialog>
    </div>
  )
}

