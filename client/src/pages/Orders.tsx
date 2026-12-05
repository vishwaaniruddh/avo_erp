import { useId, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Plus,
  Search,
  Check,
  X,
  FileText,
  Eye,
  AlertCircle,
  CheckCircle2,
  Lock,
  ArrowRight,
  ShieldCheck,
  Edit3,
} from 'lucide-react'
import { customerApi, orderApi, invoiceApi } from '@/api/services'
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
import type { Customer, Order, PaginatedResult } from '@/types'

interface DraftInvoiceItem {
  product_id?: number | null
  sku: string
  product_name: string
  quantity: number
  unit_price: number
  tax_rate: number
}

interface DraftInvoiceState {
  order: Order
  preview_number: string
  customer_id: number
  customer_name: string
  billing_address: string
  customer_tax_id: string
  po_reference: string
  payment_terms: string
  due_date: string
  discount_amount: number
  additional_charges: number
  notes: string
  items: DraftInvoiceItem[]
}

const addDaysIso = (days: number): string => {
  const dt = new Date()
  dt.setDate(dt.getDate() + days)
  return dt.toISOString().slice(0, 10)
}

const STATUS_BADGES: Record<string, 'default' | 'secondary' | 'warning' | 'success' | 'destructive' | 'info'> = {
  draft: 'secondary',
  pending_approval: 'warning',
  approved: 'default',
  invoiced: 'success',
  rejected: 'destructive',
}

export function Orders() {
  const queryClient = useQueryClient()
  const baseId = useId()
  const { canApproveOrders, canGenerateInvoices } = useAuthStore()
  const siteSettings = useSiteSettingsStore((s) => s.settings)
  const currencySymbol = siteSettings.currency_symbol || '₹'
  const companyInitials = (siteSettings.company_name || siteSettings.site_title || 'AV')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  const [searchParams, setSearchParams] = useSearchParams()
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(10)
  const status = searchParams.get('status') || ''
  const [search, setSearch] = useState('')

  const setStatus = (nextStatus: string) => {
    const next = new URLSearchParams(searchParams)
    if (nextStatus) {
      next.set('status', nextStatus)
    } else {
      next.delete('status')
    }
    setSearchParams(next, { replace: true })
    setPage(1)
  }

  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)
  const [rejectModalOrder, setRejectModalOrder] = useState<Order | null>(null)
  const [rejectReason, setRejectReason] = useState('Credit score or delivery term mismatch')
  const [draftInvoice, setDraftInvoice] = useState<DraftInvoiceState | null>(null)
  const [draftStep, setDraftStep] = useState<'edit' | 'preview'>('edit')
  const [loadingDraftId, setLoadingDraftId] = useState<number | null>(null)
  const [draftError, setDraftError] = useState<string | null>(null)
  const [lastCreatedInvoiceNumber, setLastCreatedInvoiceNumber] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const { data: customersRaw = [] } = useQuery<Customer[]>({
    queryKey: ['customers-all-billing'],
    queryFn: async () => {
      const res = await customerApi.getAll({ all: true })
      return Array.isArray(res) ? res : (res as PaginatedResult<Customer>)?.data || []
    },
  })

  // Fetch paginated orders
  const { data, isLoading } = useQuery({
    queryKey: ['orders', page, limit, status, search],
    queryFn: () => orderApi.getAll({ page, limit, status, search }) as Promise<PaginatedResult<Order>>,
  })

  // Approve Order Mutation (Approval workflow: React display actions, PHP control workflow)
  const approveMutation = useMutation({
    mutationFn: orderApi.approve,
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] })
      queryClient.invalidateQueries({ queryKey: ['products'] })
      setSelectedOrder(null)
      setFeedback({ type: 'success', message: `Order ${updated.order_number} approved & inventory decremented!` })
      setTimeout(() => setFeedback(null), 4000)
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: err.message || 'Approval rejected by server (RBAC / Stock check)' })
    },
  })

  // Reject Order Mutation
  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => orderApi.reject(id, reason),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] })
      setRejectModalOrder(null)
      setSelectedOrder(null)
      setFeedback({ type: 'success', message: `Order ${updated.order_number} rejected.` })
      setTimeout(() => setFeedback(null), 4000)
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: err.message || 'Failed to reject order' })
    },
  })

  // Generate Invoice Mutation (Authoritative invoice generation after Preview & Review)
  const invoiceMutation = useMutation({
    mutationFn: ({ orderId, draft }: { orderId: number; draft: DraftInvoiceState }) =>
      invoiceApi.generate(orderId, {
        customer_id: draft.customer_id,
        customer_name: draft.customer_name.trim(),
        billing_address: draft.billing_address.trim(),
        customer_tax_id: draft.customer_tax_id.trim(),
        po_reference: draft.po_reference.trim(),
        payment_terms: draft.payment_terms.trim(),
        due_date: draft.due_date,
        discount_amount: Number(draft.discount_amount || 0),
        additional_charges: Number(draft.additional_charges || 0),
        notes: draft.notes.trim(),
        items: draft.items.map((it) => ({
          product_id: it.product_id ?? null,
          sku: it.sku,
          product_name: it.product_name,
          quantity: Number(it.quantity),
          unit_price: Number(it.unit_price),
          tax_rate: Number(it.tax_rate),
        })),
      }),
    onSuccess: (inv) => {
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] })
      queryClient.invalidateQueries({ queryKey: ['customers'] })
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] })
      setDraftInvoice(null)
      setSelectedOrder(null)
      setLastCreatedInvoiceNumber(inv.invoice_number)
      setFeedback({
        type: 'success',
        message: `Authoritative Invoice ${inv.invoice_number} created (${formatCurrency(inv.total_amount)}) with SHA-256 Checksum!`,
      })
      setTimeout(() => {
        setFeedback(null)
        setLastCreatedInvoiceNumber(null)
      }, 7000)
    },
    onError: (err: any) => {
      setDraftError(err?.response?.data?.message || err?.message || 'Invoice generation failed')
    },
  })

  const openInvoicePreview = async (orderId: number) => {
    setLoadingDraftId(orderId)
    setDraftError(null)
    try {
      const full = await orderApi.getById(orderId)
      const matchedCustomer =
        customersRaw.find(
          (c) =>
            c.name.toLowerCase() === (full.customer_name || '').toLowerCase() ||
            (c.company || '').toLowerCase() === (full.customer_name || '').toLowerCase()
        ) || customersRaw.find((c) => c.id === full.customer_id)

      const quoteNoteMatch = (full.notes || '').match(/QUO-\d{4}-\d+/i)
      const draftItems: DraftInvoiceItem[] = (full.items || []).map((it) => ({
        product_id: it.product_id ?? null,
        sku: it.sku || 'ITEM',
        product_name: it.product_name || 'Line Item',
        quantity: Math.max(1, Number(it.quantity || 1)),
        unit_price: Number(it.unit_price || 0),
        tax_rate: Number(it.tax_rate ?? siteSettings.default_tax_rate ?? 18),
      }))

      setDraftInvoice({
        order: full,
        preview_number: `INV-${addDaysIso(0).replace(/-/g, '')}-${String(full.id).padStart(5, '0')}`,
        customer_id: matchedCustomer?.id || full.customer_id,
        customer_name: full.customer_name || matchedCustomer?.name || '',
        billing_address: matchedCustomer?.address || '',
        customer_tax_id: matchedCustomer?.tax_number || '',
        po_reference: quoteNoteMatch ? quoteNoteMatch[0] : full.order_number,
        payment_terms: 'Net 30 Days',
        due_date: addDaysIso(30),
        discount_amount: Number(full.discount_amount || 0),
        additional_charges: 0,
        notes: full.notes || `Official invoice for Sales Order ${full.order_number}`,
        items: draftItems,
      })
      setDraftStep('edit')
      setSelectedOrder(null)
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Unable to load order details for invoice preview' })
    } finally {
      setLoadingDraftId(null)
    }
  }

  const draftTotals = useMemo(() => {
    if (!draftInvoice) {
      return { subtotal: 0, tax: 0, discount: 0, charges: 0, grandTotal: 0 }
    }
    let subtotal = 0
    let tax = 0
    for (const it of draftInvoice.items) {
      const lineSub = Math.max(0, Number(it.quantity || 0)) * Math.max(0, Number(it.unit_price || 0))
      const lineTax = lineSub * (Math.max(0, Number(it.tax_rate || 0)) / 100)
      subtotal += lineSub
      tax += lineTax
    }
    const discount = Math.max(0, Number(draftInvoice.discount_amount || 0))
    const charges = Math.max(0, Number(draftInvoice.additional_charges || 0))
    const grandTotal = Math.max(0, subtotal + tax - discount + charges)
    return {
      subtotal: Number(subtotal.toFixed(2)),
      tax: Number(tax.toFixed(2)),
      discount: Number(discount.toFixed(2)),
      charges: Number(charges.toFixed(2)),
      grandTotal: Number(grandTotal.toFixed(2)),
    }
  }, [draftInvoice])

  const submitDraftInvoice = () => {
    if (!draftInvoice) return
    setDraftError(null)
    if (!draftInvoice.customer_name.trim()) {
      setDraftError('Billed customer name is required.')
      return
    }
    if (draftInvoice.items.length === 0) {
      setDraftError('At least one line item is required.')
      return
    }
    for (const it of draftInvoice.items) {
      if (!it.product_name.trim() || it.quantity <= 0 || it.unit_price < 0 || it.tax_rate < 0 || it.tax_rate > 100) {
        setDraftError('All items need a description, qty > 0, price >= 0, and tax 0–100%.')
        return
      }
    }
    invoiceMutation.mutate({ orderId: draftInvoice.order.id, draft: draftInvoice })
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Sales Order Pipeline</h1>
          <p className="text-sm text-slate-500">
            Multi-stage approval workflow with automated credit and inventory validation
          </p>
        </div>
        <Link to="/orders/new">
          <Button>
            <Plus className="w-4 h-4 mr-2" />
            Create Sales Order
          </Button>
        </Link>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-lg text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          <div className="flex items-center">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 mr-2 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 mr-2 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          {feedback.type === 'success' && lastCreatedInvoiceNumber && (
            <Link
              to="/invoices"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white hover:bg-emerald-800 font-semibold shrink-0"
            >
              Open Invoices &amp; Billing <ArrowRight className="w-3 h-3" />
            </Link>
          )}
        </div>
      )}

      {/* Quick Status Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {[
          { value: '', label: 'All Orders' },
          { value: 'pending_approval', label: 'Pending Approval' },
          { value: 'approved', label: 'Approved' },
          { value: 'invoiced', label: 'Invoiced' },
          { value: 'rejected', label: 'Rejected' },
        ].map((tab) => {
          const active = status === tab.value
          return (
            <button
              key={tab.value || 'all'}
              type="button"
              onClick={() => setStatus(tab.value)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer border ${
                active
                  ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* Filter Toolbar */}
      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row gap-4 items-center justify-between">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
            <Input
              type="text"
              placeholder="Search by Order # or Customer..."
              className="pl-9"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
            />
          </div>

          <div className="flex items-center space-x-2">
            <span className="text-xs text-slate-500 font-medium">Status Filter:</span>
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value)
                }}
                className="text-xs border border-slate-300 rounded px-2.5 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium"
              >
              <option value="">All Orders</option>
              <option value="pending_approval">Pending Approval</option>
              <option value="approved">Approved</option>
              <option value="invoiced">Invoiced</option>
              <option value="rejected">Rejected</option>
              <option value="draft">Draft</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Orders Table */}
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-center">#</TableHead>
                <TableHead>Order #</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Grand Total</TableHead>
                <TableHead>Created By</TableHead>
                <TableHead>Workflow Status</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Approval Workflow Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-32 text-center text-slate-500">
                    Loading sales orders...
                  </TableCell>
                </TableRow>
              ) : !data || data.data.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-32 text-center text-slate-500">
                    No orders found.
                  </TableCell>
                </TableRow>
              ) : (
                data.data.map((order, idx) => {
                  const isPending = order.status === 'pending_approval'
                  const isApproved = order.status === 'approved'

                  return (
                    <TableRow key={order.id}>
                      <TableCell className="text-center font-mono text-xs text-slate-400 w-10">
                        {(data.pagination.page - 1) * data.pagination.limit + idx + 1}
                      </TableCell>
                      <TableCell className="font-mono text-xs font-bold text-blue-600">
                        <div>{order.order_number}</div>
                        {order.notes && (
                          <div className="text-[10px] font-sans font-normal text-slate-400 truncate max-w-[160px]" title={order.notes}>
                            {order.notes}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="font-medium text-slate-900 max-w-[170px] truncate" title={order.customer_name}>
                        {order.customer_name}
                      </TableCell>
                      <TableCell className="font-bold text-slate-900">
                        {formatCurrency(order.grand_total)}
                      </TableCell>
                      <TableCell className="text-xs text-slate-500">{order.created_by_name}</TableCell>
                      <TableCell>
                        <Badge variant={STATUS_BADGES[order.status] || 'default'}>
                          {order.status.replace('_', ' ').toUpperCase()}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-slate-400">{formatDate(order.created_at)}</TableCell>
                      <TableCell className="text-right space-x-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={async () => {
                            const full = await orderApi.getById(order.id)
                            setSelectedOrder(full)
                          }}
                        >
                          <Eye className="w-3.5 h-3.5 mr-1" />
                          View
                        </Button>

                        {/* Approval workflow actions: React displays actions, PHP controls workflow */}
                        {isPending && canApproveOrders() && (
                          <>
                            <Button
                              variant="success"
                              size="sm"
                              isLoading={approveMutation.isPending}
                              onClick={() => approveMutation.mutate(order.id)}
                            >
                              <Check className="w-3.5 h-3.5 mr-1" />
                              Approve
                            </Button>
                            <Button
                              variant="destructive"
                              size="sm"
                              onClick={() => setRejectModalOrder(order)}
                            >
                              <X className="w-3.5 h-3.5 mr-1" />
                              Reject
                            </Button>
                          </>
                        )}

                        {isPending && !canApproveOrders() && (
                          <span className="text-[11px] text-slate-400 italic inline-flex items-center">
                            <Lock className="w-3 h-3 mr-1" />
                            Awaiting Manager
                          </span>
                        )}

                        {isApproved && canGenerateInvoices() && (
                          <Button
                            variant="default"
                            size="sm"
                            className="bg-indigo-600 hover:bg-indigo-700"
                            isLoading={loadingDraftId === order.id}
                            onClick={() => openInvoicePreview(order.id)}
                          >
                            <FileText className="w-3.5 h-3.5 mr-1" />
                            Review &amp; Invoice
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

      {/* View Order Modal */}
      <Dialog open={!!selectedOrder} onClose={() => setSelectedOrder(null)} maxWidth="max-w-2xl">
        <DialogHeader>
          <div className="flex items-center justify-between pr-8">
            <DialogTitle>Order Details: {selectedOrder?.order_number}</DialogTitle>
            {selectedOrder && (
              <Badge variant={STATUS_BADGES[selectedOrder.status] || 'default'}>
                {selectedOrder.status.replace('_', ' ').toUpperCase()}
              </Badge>
            )}
          </div>
          <DialogDescription>
            Customer: <span className="font-semibold text-slate-900">{selectedOrder?.customer_name}</span> | Placed on:{' '}
            {selectedOrder && formatDate(selectedOrder.created_at)}
          </DialogDescription>
        </DialogHeader>

        {selectedOrder && (
          <div className="py-4 space-y-4">
            {/* Line items */}
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 text-center">#</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Item</TableHead>
                    <TableHead>Qty</TableHead>
                    <TableHead>Price</TableHead>
                    <TableHead>Tax</TableHead>
                    <TableHead className="text-right">Line Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selectedOrder.items?.map((item, idx) => (
                    <TableRow key={idx}>
                      <TableCell className="text-center font-mono text-xs text-slate-400 w-10">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{item.sku}</TableCell>
                      <TableCell className="font-medium">{item.product_name}</TableCell>
                      <TableCell>{item.quantity}</TableCell>
                      <TableCell>{formatCurrency(item.unit_price)}</TableCell>
                      <TableCell className="text-xs text-slate-500">
                        {item.tax_rate}% ({formatCurrency(item.tax_amount)})
                      </TableCell>
                      <TableCell className="text-right font-semibold">
                        {formatCurrency(item.line_total)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Calculations Breakdown */}
            <div className="bg-slate-50 p-4 rounded-xl space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal:</span>
                <span className="font-medium">{formatCurrency(selectedOrder.subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Authoritative Calculated Tax:</span>
                <span className="font-medium">{formatCurrency(selectedOrder.tax_amount)}</span>
              </div>
              {selectedOrder.discount_amount > 0 && (
                <div className="flex justify-between text-emerald-600">
                  <span>Discount Applied:</span>
                  <span>-{formatCurrency(selectedOrder.discount_amount)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold text-slate-900 pt-2 border-t border-slate-200">
                <span>Authoritative Grand Total:</span>
                <span>{formatCurrency(selectedOrder.grand_total)}</span>
              </div>
            </div>

            {selectedOrder.notes && (
              <div className="text-xs text-slate-500 p-3 bg-white border border-slate-200 rounded-lg">
                <span className="font-semibold text-slate-700">Order Notes:</span> {selectedOrder.notes}
              </div>
            )}

            {selectedOrder.rejection_reason && (
              <div className="text-xs text-rose-700 p-3 bg-rose-50 border border-rose-200 rounded-lg">
                <span className="font-semibold">Rejection Reason:</span> {selectedOrder.rejection_reason}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => setSelectedOrder(null)}>
            Close
          </Button>
          {selectedOrder?.status === 'pending_approval' && canApproveOrders() && (
            <Button
              variant="success"
              isLoading={approveMutation.isPending}
              onClick={() => approveMutation.mutate(selectedOrder.id)}
            >
              <Check className="w-4 h-4 mr-1.5" />
              Approve Order
            </Button>
          )}
          {selectedOrder?.status === 'approved' && canGenerateInvoices() && (
            <Button
              variant="default"
              className="bg-indigo-600 hover:bg-indigo-700"
              isLoading={loadingDraftId === selectedOrder.id}
              onClick={() => openInvoicePreview(selectedOrder.id)}
            >
              <FileText className="w-4 h-4 mr-1.5" />
              Review &amp; Generate Invoice
            </Button>
          )}
        </DialogFooter>
      </Dialog>

      {/* Reject Modal */}
      <Dialog open={!!rejectModalOrder} onClose={() => setRejectModalOrder(null)}>
        <DialogHeader>
          <DialogTitle>Reject Order: {rejectModalOrder?.order_number}</DialogTitle>
          <DialogDescription>Please provide a reason for rejecting this order workflow</DialogDescription>
        </DialogHeader>
        <div className="py-4 space-y-2">
          <Label>Rejection Reason</Label>
          <Input
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Reason for rejection..."
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setRejectModalOrder(null)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            isLoading={rejectMutation.isPending}
            onClick={() => {
              if (rejectModalOrder) {
                rejectMutation.mutate({ id: rejectModalOrder.id, reason: rejectReason })
              }
            }}
          >
            Confirm Rejection
          </Button>
        </DialogFooter>
      </Dialog>

      {/* Draft Invoice Review, Edit & Print-Preview Modal */}
      <Dialog
        open={!!draftInvoice}
        onClose={() => setDraftInvoice(null)}
        maxWidth="max-w-4xl"
        ariaLabel="Review and generate invoice"
      >
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
            <div>
              <DialogTitle className="flex items-center gap-2 text-base">
                <FileText className="w-4 h-4 text-indigo-600" />
                Pre-Billing Review &amp; Invoice Draft — {draftInvoice?.order.order_number}
              </DialogTitle>
              <DialogDescription>
                Review or customize billing info, line items, taxes, discount, freight charges, and preview the final bill before stamping.
              </DialogDescription>
            </div>
            <Badge variant="warning">DRAFT PREVIEW (NOT YET ISSUED)</Badge>
          </div>
        </DialogHeader>

        {draftInvoice && (
          <div className="py-3 space-y-4">
            {/* Step Toggle */}
            <div className="flex items-center gap-2 border-b border-slate-200 pb-2.5">
              <button
                type="button"
                onClick={() => setDraftStep('edit')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer border transition-colors ${
                  draftStep === 'edit'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                1. Edit Billing Details &amp; Items
              </button>
              <button
                type="button"
                onClick={() => setDraftStep('preview')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer border transition-colors ${
                  draftStep === 'preview'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                2. Proforma Bill Preview
              </button>
            </div>

            {draftStep === 'edit' ? (
              <div className="space-y-4">
                {/* Customer & Billing Terms */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50/80 p-3 rounded-lg border border-slate-200">
                  <div>
                    <Label htmlFor={`${baseId}-cust-link`} className="text-xs font-semibold">
                      Customer Account (Master)
                    </Label>
                    <select
                      id={`${baseId}-cust-link`}
                      value={draftInvoice.customer_id}
                      onChange={(e) => {
                        const cid = Number(e.target.value)
                        const c = customersRaw.find((x) => x.id === cid)
                        setDraftInvoice((prev) =>
                          prev
                            ? {
                                ...prev,
                                customer_id: cid,
                                customer_name: c ? c.name : prev.customer_name,
                                billing_address: c?.address || prev.billing_address,
                                customer_tax_id: c?.tax_number || prev.customer_tax_id,
                              }
                            : prev
                        )
                      }}
                      className="mt-1 h-8 w-full px-2 text-xs rounded-md border border-slate-200 bg-white"
                    >
                      {customersRaw.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}{c.company ? ` (${c.company})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <Label htmlFor={`${baseId}-bill-name`} className="text-xs font-semibold">
                      Billed To Name *
                    </Label>
                    <Input
                      id={`${baseId}-bill-name`}
                      value={draftInvoice.customer_name}
                      onChange={(e) =>
                        setDraftInvoice((prev) => (prev ? { ...prev, customer_name: e.target.value } : prev))
                      }
                      className="mt-1 h-8 text-xs"
                      required
                    />
                  </div>

                  <div>
                    <Label htmlFor={`${baseId}-tax-id`} className="text-xs font-semibold">
                      Customer Tax ID / GSTIN
                    </Label>
                    <Input
                      id={`${baseId}-tax-id`}
                      value={draftInvoice.customer_tax_id}
                      onChange={(e) =>
                        setDraftInvoice((prev) => (prev ? { ...prev, customer_tax_id: e.target.value } : prev))
                      }
                      placeholder="e.g. 27AABCU9603R1ZM"
                      className="mt-1 h-8 text-xs font-mono"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <Label htmlFor={`${baseId}-addr`} className="text-xs font-semibold">
                      Billing Address
                    </Label>
                    <Input
                      id={`${baseId}-addr`}
                      value={draftInvoice.billing_address}
                      onChange={(e) =>
                        setDraftInvoice((prev) => (prev ? { ...prev, billing_address: e.target.value } : prev))
                      }
                      placeholder="Complete billing street, city, state & PIN"
                      className="mt-1 h-8 text-xs"
                    />
                  </div>

                  <div>
                    <Label htmlFor={`${baseId}-poref`} className="text-xs font-semibold">
                      Buyer PO / Ref #
                    </Label>
                    <Input
                      id={`${baseId}-poref`}
                      value={draftInvoice.po_reference}
                      onChange={(e) =>
                        setDraftInvoice((prev) => (prev ? { ...prev, po_reference: e.target.value } : prev))
                      }
                      className="mt-1 h-8 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <Label htmlFor={`${baseId}-terms`} className="text-xs font-semibold">
                      Payment Terms
                    </Label>
                    <select
                      id={`${baseId}-terms`}
                      value={draftInvoice.payment_terms}
                      onChange={(e) => {
                        const terms = e.target.value
                        const days =
                          terms === 'Due on Receipt'
                            ? 0
                            : terms === 'Net 15 Days'
                            ? 15
                            : terms === 'Net 45 Days'
                            ? 45
                            : 30
                        setDraftInvoice((prev) =>
                          prev ? { ...prev, payment_terms: terms, due_date: addDaysIso(days) } : prev
                        )
                      }}
                      className="mt-1 h-8 w-full px-2 text-xs rounded-md border border-slate-200 bg-white"
                    >
                      <option value="Net 30 Days">Net 30 Days</option>
                      <option value="Net 15 Days">Net 15 Days</option>
                      <option value="Net 45 Days">Net 45 Days</option>
                      <option value="Due on Receipt">Due on Receipt (Immediate)</option>
                      <option value="50% Advance / 50% POD">50% Advance / 50% POD</option>
                    </select>
                  </div>

                  <div>
                    <Label htmlFor={`${baseId}-due`} className="text-xs font-semibold">
                      Due Date *
                    </Label>
                    <Input
                      id={`${baseId}-due`}
                      type="date"
                      value={draftInvoice.due_date}
                      onChange={(e) =>
                        setDraftInvoice((prev) => (prev ? { ...prev, due_date: e.target.value } : prev))
                      }
                      className="mt-1 h-8 text-xs font-mono"
                      required
                    />
                  </div>
                </div>

                {/* Editable Line Items */}
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-8 text-center">#</TableHead>
                        <TableHead>SKU</TableHead>
                        <TableHead>Description</TableHead>
                        <TableHead className="w-20 text-right">Qty</TableHead>
                        <TableHead className="w-28 text-right">Unit Price ({currencySymbol})</TableHead>
                        <TableHead className="w-20 text-right">Tax %</TableHead>
                        <TableHead className="text-right">Line Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {draftInvoice.items.map((item, idx) => {
                        const lSub = Math.max(0, Number(item.quantity || 0)) * Math.max(0, Number(item.unit_price || 0))
                        const lTot = lSub * (1 + Math.max(0, Number(item.tax_rate || 0)) / 100)
                        return (
                          <TableRow key={idx}>
                            <TableCell className="text-center font-mono text-xs text-slate-400">{idx + 1}</TableCell>
                            <TableCell className="font-mono text-[11px]">{item.sku}</TableCell>
                            <TableCell>
                              <Input
                                value={item.product_name}
                                onChange={(e) => {
                                  const next = [...draftInvoice.items]
                                  next[idx] = { ...next[idx], product_name: e.target.value }
                                  setDraftInvoice({ ...draftInvoice, items: next })
                                }}
                                className="h-7 text-xs min-w-[160px]"
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                type="number"
                                min={1}
                                value={item.quantity}
                                onChange={(e) => {
                                  const next = [...draftInvoice.items]
                                  next[idx] = { ...next[idx], quantity: Math.max(1, parseInt(e.target.value || '1', 10)) }
                                  setDraftInvoice({ ...draftInvoice, items: next })
                                }}
                                className="h-7 text-xs font-mono text-right w-18 ml-auto"
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                type="number"
                                step="0.01"
                                min={0}
                                value={item.unit_price}
                                onChange={(e) => {
                                  const next = [...draftInvoice.items]
                                  next[idx] = { ...next[idx], unit_price: Math.max(0, parseFloat(e.target.value || '0')) }
                                  setDraftInvoice({ ...draftInvoice, items: next })
                                }}
                                className="h-7 text-xs font-mono text-right w-26 ml-auto"
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                type="number"
                                step="0.1"
                                min={0}
                                max={100}
                                value={item.tax_rate}
                                onChange={(e) => {
                                  const next = [...draftInvoice.items]
                                  next[idx] = { ...next[idx], tax_rate: Math.max(0, parseFloat(e.target.value || '0')) }
                                  setDraftInvoice({ ...draftInvoice, items: next })
                                }}
                                className="h-7 text-xs font-mono text-right w-18 ml-auto"
                              />
                            </TableCell>
                            <TableCell className="text-right font-mono font-semibold text-slate-900">
                              {formatCurrency(lTot)}
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>

                {/* Adjustments & Live Totals */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label htmlFor={`${baseId}-disc`} className="text-xs font-semibold">
                          Discount ({currencySymbol})
                        </Label>
                        <Input
                          id={`${baseId}-disc`}
                          type="number"
                          step="0.01"
                          min={0}
                          value={draftInvoice.discount_amount}
                          onChange={(e) =>
                            setDraftInvoice({
                              ...draftInvoice,
                              discount_amount: Math.max(0, parseFloat(e.target.value || '0')),
                            })
                          }
                          className="mt-1 h-8 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <Label htmlFor={`${baseId}-charges`} className="text-xs font-semibold">
                          Freight / Extra Charges ({currencySymbol})
                        </Label>
                        <Input
                          id={`${baseId}-charges`}
                          type="number"
                          step="0.01"
                          min={0}
                          value={draftInvoice.additional_charges}
                          onChange={(e) =>
                            setDraftInvoice({
                              ...draftInvoice,
                              additional_charges: Math.max(0, parseFloat(e.target.value || '0')),
                            })
                          }
                          className="mt-1 h-8 text-xs font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <Label htmlFor={`${baseId}-notes`} className="text-xs font-semibold">
                        Invoice Notes / Bank &amp; Declaration Remarks
                      </Label>
                      <textarea
                        id={`${baseId}-notes`}
                        rows={2}
                        value={draftInvoice.notes}
                        onChange={(e) => setDraftInvoice({ ...draftInvoice, notes: e.target.value })}
                        className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal (Taxable Value):</span>
                      <span className="font-mono font-medium">{formatCurrency(draftTotals.subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Calculated GST / Tax:</span>
                      <span className="font-mono font-medium">{formatCurrency(draftTotals.tax)}</span>
                    </div>
                    {draftTotals.discount > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Discount (-):</span>
                        <span className="font-mono">-{formatCurrency(draftTotals.discount)}</span>
                      </div>
                    )}
                    {draftTotals.charges > 0 && (
                      <div className="flex justify-between text-slate-700">
                        <span>Freight / Extra Charges (+):</span>
                        <span className="font-mono">+{formatCurrency(draftTotals.charges)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-base font-bold text-slate-900 border-t border-slate-300 pt-2">
                      <span>Proposed Final Bill Total:</span>
                      <span className="font-mono text-indigo-700">{formatCurrency(draftTotals.grandTotal)}</span>
                    </div>
                    <p className="text-[10px] text-slate-400">
                      Original Sales Order Total: {formatCurrency(draftInvoice.order.grand_total)}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              /* STEP 2: PROFORMA TAX INVOICE PREVIEW */
              <div className="border border-slate-200 rounded-xl p-5 bg-white space-y-5 shadow-2xs">
                <div className="flex justify-between items-start border-b border-slate-200 pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold text-xs">
                        {companyInitials}
                      </div>
                      <h3 className="text-lg font-bold text-slate-900">
                        {siteSettings.company_name || siteSettings.site_title || 'AVO ERP'}
                      </h3>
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
                    <div className="text-xl font-extrabold text-indigo-700 tracking-tight">PROFORMA INVOICE</div>
                    <div className="font-mono text-xs text-slate-500">
                      {draftInvoice.preview_number}
                    </div>
                    <Badge variant="warning">DRAFT — READY TO ISSUE</Badge>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-6 text-xs">
                  <div>
                    <p className="font-bold text-slate-400 uppercase tracking-wider mb-1">Billed To:</p>
                    <p className="font-bold text-sm text-slate-900">{draftInvoice.customer_name}</p>
                    {draftInvoice.billing_address && <p className="text-slate-600">{draftInvoice.billing_address}</p>}
                    {draftInvoice.customer_tax_id && (
                      <p className="text-slate-500 font-mono mt-1">Tax ID: {draftInvoice.customer_tax_id}</p>
                    )}
                  </div>
                  <div className="text-right space-y-1">
                    <p>
                      <span className="text-slate-400 font-semibold">Order Ref:</span>{' '}
                      <span className="font-mono font-semibold text-blue-600">{draftInvoice.order.order_number}</span>
                    </p>
                    {draftInvoice.po_reference && (
                      <p>
                        <span className="text-slate-400 font-semibold">Buyer PO / Ref:</span>{' '}
                        <span className="font-mono font-medium text-slate-800">{draftInvoice.po_reference}</span>
                      </p>
                    )}
                    <p>
                      <span className="text-slate-400 font-semibold">Payment Terms:</span>{' '}
                      <span className="font-medium text-slate-800">{draftInvoice.payment_terms}</span>
                    </p>
                    <p>
                      <span className="text-slate-400 font-semibold">Due Date:</span>{' '}
                      <span className="font-bold text-slate-900">{draftInvoice.due_date}</span>
                    </p>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10 text-center">#</TableHead>
                        <TableHead>SKU</TableHead>
                        <TableHead>Description</TableHead>
                        <TableHead className="text-right">Qty</TableHead>
                        <TableHead className="text-right">Unit Price</TableHead>
                        <TableHead className="text-right">Tax</TableHead>
                        <TableHead className="text-right">Line Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {draftInvoice.items.map((it, i) => {
                        const lSub = it.quantity * it.unit_price
                        const lTax = lSub * (it.tax_rate / 100)
                        return (
                          <TableRow key={i}>
                            <TableCell className="text-center font-mono text-xs text-slate-400">{i + 1}</TableCell>
                            <TableCell className="font-mono text-xs">{it.sku}</TableCell>
                            <TableCell className="font-medium">{it.product_name}</TableCell>
                            <TableCell className="text-right">{it.quantity}</TableCell>
                            <TableCell className="text-right">{formatCurrency(it.unit_price)}</TableCell>
                            <TableCell className="text-right text-slate-500">
                              {it.tax_rate}% ({formatCurrency(lTax)})
                            </TableCell>
                            <TableCell className="text-right font-bold">{formatCurrency(lSub + lTax)}</TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>

                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1 max-w-md w-full">
                    <div className="flex items-center font-semibold text-slate-700">
                      <ShieldCheck className="w-4 h-4 mr-1 text-indigo-600" />
                      Bill Notes &amp; Security Stamp Notice
                    </div>
                    <p className="text-slate-600">{draftInvoice.notes || 'Standard terms apply.'}</p>
                    <p className="text-[10px] text-slate-400 italic">
                      Confirming will lock this bill with a permanent PHP SHA-256 cryptographic checksum.
                    </p>
                  </div>

                  <div className="w-full sm:w-64 space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal:</span>
                      <span className="font-mono">{formatCurrency(draftTotals.subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Calculated Tax:</span>
                      <span className="font-mono">{formatCurrency(draftTotals.tax)}</span>
                    </div>
                    {draftTotals.discount > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Discount:</span>
                        <span className="font-mono">-{formatCurrency(draftTotals.discount)}</span>
                      </div>
                    )}
                    {draftTotals.charges > 0 && (
                      <div className="flex justify-between text-slate-700">
                        <span>Extra Charges:</span>
                        <span className="font-mono">+{formatCurrency(draftTotals.charges)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-base font-bold text-slate-900 border-t border-slate-300 pt-2">
                      <span>Final Bill Total:</span>
                      <span className="font-mono text-indigo-700">{formatCurrency(draftTotals.grandTotal)}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {draftError && (
              <div className="p-2.5 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{draftError}</span>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="border-t border-slate-100 pt-3">
          <Button variant="outline" onClick={() => setDraftInvoice(null)}>
            Cancel
          </Button>
          {draftStep === 'edit' ? (
            <>
              <Button variant="secondary" onClick={() => setDraftStep('preview')}>
                <Eye className="w-4 h-4 mr-1.5" />
                Preview Bill Layout
              </Button>
              <Button
                className="bg-indigo-600 hover:bg-indigo-700"
                isLoading={invoiceMutation.isPending}
                onClick={submitDraftInvoice}
              >
                <CheckCircle2 className="w-4 h-4 mr-1.5" />
                Confirm &amp; Issue Bill
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setDraftStep('edit')}>
                <Edit3 className="w-4 h-4 mr-1.5" />
                Back to Edit Changes
              </Button>
              <Button
                className="bg-indigo-600 hover:bg-indigo-700"
                isLoading={invoiceMutation.isPending}
                onClick={submitDraftInvoice}
              >
                <CheckCircle2 className="w-4 h-4 mr-1.5" />
                Proceed &amp; Create Final Bill
              </Button>
            </>
          )}
        </DialogFooter>
      </Dialog>
    </div>
  )
}
