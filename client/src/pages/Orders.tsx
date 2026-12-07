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
  KeyRound,
  PauseCircle,
  PlayCircle,
  AlertTriangle,
  Wifi,
  Layers,
  Activity,
  ClipboardList,
} from 'lucide-react'
import { customerApi, orderApi, invoiceApi, salesOrderM4Api } from '@/api/services'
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
import { M4OrderWizardTab } from '@/components/sales-m4/M4OrderWizardTab'
import { M4CreditHoldWatchlistTab } from '@/components/sales-m4/M4CreditHoldWatchlistTab'
import { M4TallyOutboxTab } from '@/components/sales-m4/M4TallyOutboxTab'
import { M4ZeroValueOpexTab } from '@/components/sales-m4/M4ZeroValueOpexTab'
import { M4CfoOverrideDialog } from '@/components/sales-m4/M4CfoOverrideDialog'
import { M4PlaceHoldDialog } from '@/components/sales-m4/M4PlaceHoldDialog'
import { M4_SUPPLY_TYPE_LIST, getSupplyTypeMeta, M4_HOLD_REASON_LABELS } from '@/components/sales-m4/m4Constants'
import { formatCurrency, formatDate } from '@/lib/utils'
import type { Customer, Order, PaginatedResult } from '@/types'

import { Select } from '@/components/ui/searchable-select'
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
  on_hold: 'destructive',
  invoiced: 'success',
  rejected: 'destructive',
}

type M4TabKey = 'register' | 'wizard' | 'credit' | 'tally' | 'opex'

export function Orders() {
  const queryClient = useQueryClient()
  const baseId = useId()
  const { canApproveOrders, canGenerateInvoices, canCfoWriteOffClaims } = useAuthStore()
  const siteSettings = useSiteSettingsStore((s) => s.settings)
  const currencySymbol = siteSettings.currency_symbol || '₹'
  const companyInitials = (siteSettings.company_name || siteSettings.site_title || 'AV')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  const [searchParams, setSearchParams] = useSearchParams()
  const rawTab = (searchParams.get('tab') || 'register') as M4TabKey
  const activeTab: M4TabKey = ['register', 'wizard', 'credit', 'tally', 'opex'].includes(rawTab)
    ? rawTab
    : 'register'

  const setActiveTab = (nextTab: M4TabKey) => {
    const next = new URLSearchParams(searchParams)
    if (nextTab === 'register') {
      next.delete('tab')
    } else {
      next.set('tab', nextTab)
    }
    setSearchParams(next, { replace: true })
  }

  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const status = searchParams.get('status') || ''
  const [supplyTypeFilter, setSupplyTypeFilter] = useState('')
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
  const [cfoModalOrder, setCfoModalOrder] = useState<Order | null>(null)
  const [cfoError, setCfoError] = useState<string | null>(null)
  const [holdDialogState, setHoldDialogState] = useState<{ mode: 'place' | 'release'; order: Order } | null>(null)
  const [holdError, setHoldError] = useState<string | null>(null)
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

  // Fetch paginated M4 Sales Orders
  const { data, isLoading } = useQuery({
    queryKey: ['sales-m4', 'orders', page, limit, status, supplyTypeFilter, search],
    queryFn: () =>
      salesOrderM4Api.getAll({ page, limit, status, supply_type: supplyTypeFilter, search }),
  })

  const invalidateAllOrderQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['orders'] })
    queryClient.invalidateQueries({ queryKey: ['sales-m4'] })
    queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] })
    queryClient.invalidateQueries({ queryKey: ['products'] })
    queryClient.invalidateQueries({ queryKey: ['customers'] })
  }

  // Approve Order Mutation (legacy pending_approval workflow preserved)
  const approveMutation = useMutation({
    mutationFn: orderApi.approve,
    onSuccess: (updated) => {
      invalidateAllOrderQueries()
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
      invalidateAllOrderQueries()
      setRejectModalOrder(null)
      setSelectedOrder(null)
      setFeedback({ type: 'success', message: `Order ${updated.order_number} rejected.` })
      setTimeout(() => setFeedback(null), 4000)
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: err.message || 'Failed to reject order' })
    },
  })

  // CFO Cryptographic Override Mutation (SO-10 / SO-09)
  const cfoOverrideMutation = useMutation({
    mutationFn: ({ orderId, reason }: { orderId: number; reason: string }) =>
      salesOrderM4Api.cfoOverride(orderId, reason),
    onSuccess: (updated) => {
      invalidateAllOrderQueries()
      setCfoModalOrder(null)
      setCfoError(null)
      if (selectedOrder?.id === updated.id) {
        setSelectedOrder(updated)
      }
      setFeedback({
        type: 'success',
        message: `CFO SHA-256 Override signed for ${updated.order_number}. Stock depleted & voucher pushed to Tally outbox.`,
      })
      setTimeout(() => setFeedback(null), 6000)
    },
    onError: (err: any) => {
      setCfoError(err?.response?.data?.message || err.message || 'Failed to execute CFO override')
    },
  })

  // Hold / Release Hold Mutations (SO-12)
  const placeHoldMutation = useMutation({
    mutationFn: ({ orderId, holdReason, holdNotes }: { orderId: number; holdReason: string; holdNotes: string }) =>
      salesOrderM4Api.placeHold(orderId, holdReason, holdNotes),
    onSuccess: (updated) => {
      invalidateAllOrderQueries()
      setHoldDialogState(null)
      setHoldError(null)
      if (selectedOrder?.id === updated.id) setSelectedOrder(updated)
      setFeedback({ type: 'success', message: `Order ${updated.order_number} placed on SLA Hold (${updated.hold_reason}).` })
      setTimeout(() => setFeedback(null), 4000)
    },
    onError: (err: any) => {
      setHoldError(err?.response?.data?.message || err.message || 'Failed to place hold')
    },
  })

  const releaseHoldMutation = useMutation({
    mutationFn: ({ orderId, poNum, notes }: { orderId: number; poNum: string; notes: string }) =>
      salesOrderM4Api.releaseHold(orderId, { customer_po_number: poNum, notes }),
    onSuccess: (updated) => {
      invalidateAllOrderQueries()
      setHoldDialogState(null)
      setHoldError(null)
      if (selectedOrder?.id === updated.id) setSelectedOrder(updated)
      setFeedback({
        type: 'success',
        message: `Hold closed for ${updated.order_number} — current workflow status: ${updated.status.toUpperCase()}.`,
      })
      setTimeout(() => setFeedback(null), 5000)
    },
    onError: (err: any) => {
      setHoldError(err?.response?.data?.message || err.message || 'Failed to release hold')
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
      invalidateAllOrderQueries()
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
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
      const full = await salesOrderM4Api.getById(orderId)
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
        billing_address: full.consignee_address || matchedCustomer?.address || '',
        customer_tax_id: full.buyer_gstin || matchedCustomer?.tax_number || '',
        po_reference: full.customer_po_number || (quoteNoteMatch ? quoteNoteMatch[0] : full.order_number),
        payment_terms: full.payment_terms || 'Net 30 Days',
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

  const summary = data?.summary

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Sales Order &amp; Credit Control Engine (M4)
          </h1>
          <p className="text-sm text-slate-500">
            Universal Gate 1 PO verification, Buyer GSTIN vault, Credit &amp; Overdue screening, Net SLA aging, and durable Tally Outbox
          </p>
        </div>
        <Button onClick={() => setActiveTab('wizard')}>
          <Plus className="w-4 h-4 mr-2" />
          New Gate 1 Sales Order
        </Button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[10px] font-bold uppercase text-slate-500">Total Sales Orders</div>
            <div className="text-xl font-bold text-slate-900 mt-0.5">{summary?.total_orders ?? data?.pagination.total ?? 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[10px] font-bold uppercase text-rose-600">Gate 1.4 / Active Holds</div>
            <div className="text-xl font-bold text-rose-700 mt-0.5">{summary?.on_hold_count ?? 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[10px] font-bold uppercase text-amber-700">SLA Watchlist (&gt;7d)</div>
            <div className="text-xl font-bold text-amber-800 mt-0.5">{summary?.watchlist_alerts ?? 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[10px] font-bold uppercase text-indigo-700">Tally Outbox Pending</div>
            <div className="text-xl font-bold text-indigo-800 mt-0.5">{summary?.tally_pending_count ?? 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <div className="text-[10px] font-bold uppercase text-purple-700">Zero-Value / Opex</div>
            <div className="text-xl font-bold text-purple-800 mt-0.5">{summary?.zero_value_count ?? 0}</div>
          </CardContent>
        </Card>
      </div>

      {feedback && (
        <div
          role="status"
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

      {/* Module 10 Sub-Module Tabs */}
      <div
        role="tablist"
        aria-label="Sales Order Module 10 Views"
        className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto"
      >
        {[
          { key: 'register' as M4TabKey, label: 'Sales Orders & Gate 1 Register', icon: ClipboardList },
          { key: 'wizard' as M4TabKey, label: 'Create SO Wizard (SO-01..09)', icon: Plus },
          { key: 'credit' as M4TabKey, label: 'Credit & Hold SLA Watchlist (SO-10, 12)', icon: Activity },
          { key: 'tally' as M4TabKey, label: 'Tally Outbox (SO-11)', icon: Wifi },
          { key: 'opex' as M4TabKey, label: 'Zero-Value & Opex (SO-13)', icon: Layers },
        ].map((t) => {
          const Icon = t.icon
          const selected = activeTab === t.key
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(t.key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap border-b-[3px] transition-colors cursor-pointer ${
                selected
                  ? 'border-slate-900 text-slate-900 bg-white'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          )
        })}
      </div>

      {activeTab === 'wizard' && (
        <M4OrderWizardTab
          onCreated={(created) => {
            setActiveTab('register')
            setFeedback({
              type: created.status === 'on_hold' ? 'error' : 'success',
              message:
                created.status === 'on_hold'
                  ? `Order ${created.order_number} created and placed ON HOLD (${created.hold_reason || created.credit_check_status}).`
                  : `Order ${created.order_number} verified & released (${created.is_zero_value_opex ? 'Zero-Value Opex Allocation' : formatCurrency(created.grand_total)}).`,
            })
            setTimeout(() => setFeedback(null), 6000)
          }}
        />
      )}

      {activeTab === 'credit' && (
        <M4CreditHoldWatchlistTab
          onOpenCfoOverride={(order) => {
            setCfoError(null)
            setCfoModalOrder(order)
          }}
          onOpenPlaceHold={(order) => {
            setHoldError(null)
            setHoldDialogState({ mode: 'place', order })
          }}
          onOpenReleaseHold={(order) => {
            setHoldError(null)
            setHoldDialogState({ mode: 'release', order })
          }}
        />
      )}

      {activeTab === 'tally' && <M4TallyOutboxTab />}

      {activeTab === 'opex' && <M4ZeroValueOpexTab />}

      {activeTab === 'register' && (
        <div className="space-y-4">
          {/* Quick Status Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { value: '', label: 'All Orders' },
              { value: 'on_hold', label: 'Gate 1.4 Hold' },
              { value: 'pending_approval', label: 'Pending Approval' },
              { value: 'approved', label: 'Approved / Released' },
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
                <Search className="w-4 h-4 absolute left-2 top-2 text-slate-400" />
                <Input
                  type="text"
                  placeholder="Search Order #, Customer, PO # or GSTIN..."
                  className="pl-7"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    setPage(1)
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center space-x-2">
                  <span className="text-xs text-slate-500 font-medium">Supply Type:</span>
                  <Select
                    aria-label="Filter by Supply Type"
                    value={supplyTypeFilter}
                    onChange={(e) => {
                      setSupplyTypeFilter(e.target.value)
                      setPage(1)
                    }}
                    className="text-xs h-8 border-b border-zinc-300 bg-transparent focus:outline-none font-medium"
                  >
                    <option value="">All Supply Types</option>
                    {M4_SUPPLY_TYPE_LIST.map((st) => (
                      <option key={st.key} value={st.key}>
                        {st.label}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="flex items-center space-x-2">
                  <span className="text-xs text-slate-500 font-medium">Status Filter:</span>
                  <Select
                    aria-label="Filter by Order Status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="text-xs h-8 border-b border-zinc-300 bg-transparent focus:outline-none font-medium"
                  >
                    <option value="">All Orders</option>
                    <option value="on_hold">Gate 1.4 On Hold</option>
                    <option value="pending_approval">Pending Approval</option>
                    <option value="approved">Approved</option>
                    <option value="invoiced">Invoiced</option>
                    <option value="rejected">Rejected</option>
                    <option value="draft">Draft</option>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Orders Table */}
          <Card>
            <CardContent className="p-0">
              <Table tableKey="sales_orders_register">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 text-center">#</TableHead>
                    <TableHead>Order &amp; Supply Type</TableHead>
                    <TableHead>Customer &amp; GSTIN</TableHead>
                    <TableHead>Verified PO</TableHead>
                    <TableHead>Total</TableHead>
                    <TableHead>Gate &amp; Status</TableHead>
                    <TableHead>Net SLA / Tally</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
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
                      const isHold = order.status === 'on_hold' || Boolean(order.is_on_hold)
                      const isZeroOpex = Boolean(order.is_zero_value_opex)
                      const stMeta = getSupplyTypeMeta(order.supply_type)
                      const isCreditOrEpcHold =
                        ['Blocked_Overdue', 'Blocked_Limit', 'Blocked_EPC'].includes(
                          order.credit_check_status || ''
                        ) ||
                        ['Credit_Exposure', 'Overdue_Invoice', 'CFO_EPC_Signoff'].includes(
                          order.hold_reason || ''
                        )

                      return (
                        <TableRow key={order.id}>
                          <TableCell className="text-center font-mono text-xs text-slate-400 w-10">
                            {(data.pagination.page - 1) * data.pagination.limit + idx + 1}
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="font-mono font-bold text-blue-600">{order.order_number}</div>
                            <div className="flex flex-wrap items-center gap-1 mt-0.5">
                              <span
                                className={`inline-flex px-1.5 py-0.2 rounded text-[10px] font-semibold border ${stMeta.badgeClass}`}
                              >
                                {stMeta.label}
                              </span>
                              <span className="text-[10px] text-slate-400">{formatDate(order.created_at)}</span>
                            </div>
                          </TableCell>
                          <TableCell className="max-w-[175px]">
                            <div className="font-medium text-xs text-slate-900 truncate" title={order.customer_name}>
                              {order.customer_name}
                            </div>
                            <div className="text-[10px] font-mono text-slate-500 truncate">
                              {order.place_of_supply_state ? `${order.place_of_supply_state}` : 'Domestic'}
                              {order.buyer_gstin ? ` · ${order.buyer_gstin}` : ''}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs max-w-[130px]">
                            {order.customer_po_number ? (
                              <div>
                                <div className="font-mono font-semibold text-slate-800 truncate" title={order.customer_po_number}>
                                  {order.customer_po_number}
                                </div>
                                <div className="text-[10px] text-emerald-700 font-medium">
                                  {order.po_verified ? 'PO Verified' : 'Pending PO'}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">Legacy / No PO</span>
                            )}
                          </TableCell>
                          <TableCell className="font-bold text-slate-900 text-xs whitespace-nowrap">
                            {isZeroOpex ? (
                              <div>
                                <span className="text-purple-700 font-mono">₹0.00</span>
                                <div className="text-[9px] text-purple-600 font-normal">Opex Asset</div>
                              </div>
                            ) : (
                              formatCurrency(order.grand_total)
                            )}
                          </TableCell>
                          <TableCell className="space-y-1">
                            <div>
                              <Badge variant={STATUS_BADGES[order.status] || 'default'}>
                                {order.status.replace('_', ' ').toUpperCase()}
                              </Badge>
                            </div>
                            {isHold && order.hold_reason && (
                              <div className="text-[10px] font-medium text-rose-700">
                                {M4_HOLD_REASON_LABELS[order.hold_reason] || order.hold_reason}
                              </div>
                            )}
                            {!isHold && order.credit_check_status && order.credit_check_status !== 'Cleared' && (
                              <div className="text-[10px] font-medium text-slate-600">
                                {order.credit_check_status}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-xs font-mono space-y-1">
                            <div>{order.sla ? `${order.sla.net_operating_aging_days}d Net` : '0d Net'}</div>
                            <div>
                              <Badge
                                variant={
                                  order.tally_sync_status === 'synced'
                                    ? 'success'
                                    : order.tally_sync_status === 'queued' || order.tally_sync_status === 'retrying'
                                      ? 'warning'
                                      : 'secondary'
                                }
                              >
                                Tally: {(order.tally_sync_status || 'pending').toUpperCase()}
                              </Badge>
                            </div>
                            {order.sla?.sla_watchlist && (
                              <Badge variant="destructive" className="text-[9px]">
                                <AlertTriangle className="w-2.5 h-2.5 mr-0.5" />
                                &gt;7d Hold
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right space-x-1 whitespace-nowrap">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={async () => {
                                const full = await salesOrderM4Api.getById(order.id)
                                setSelectedOrder(full)
                              }}
                            >
                              <Eye className="w-3.5 h-3.5 mr-1" />
                              View
                            </Button>

                            {isHold && isCreditOrEpcHold && canCfoWriteOffClaims() && (
                              <Button
                                variant="destructive"
                                size="sm"
                                onClick={() => {
                                  setCfoError(null)
                                  setCfoModalOrder(order)
                                }}
                              >
                                <KeyRound className="w-3.5 h-3.5 mr-1" />
                                CFO Override
                              </Button>
                            )}

                            {isHold && !isCreditOrEpcHold && (
                              <Button
                                variant="success"
                                size="sm"
                                onClick={() => {
                                  setHoldError(null)
                                  setHoldDialogState({ mode: 'release', order })
                                }}
                              >
                                <PlayCircle className="w-3.5 h-3.5 mr-1" />
                                Release Hold
                              </Button>
                            )}

                            {!isHold && order.status !== 'invoiced' && order.status !== 'rejected' && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setHoldError(null)
                                  setHoldDialogState({ mode: 'place', order })
                                }}
                              >
                                <PauseCircle className="w-3.5 h-3.5 mr-1" />
                                Hold
                              </Button>
                            )}

                            {/* Legacy Approval workflow actions preserved */}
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

                            {isApproved && !isZeroOpex && canGenerateInvoices() && (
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
        </div>
      )}

      {/* View Order Modal (Enriched with Module 10 Metadata) */}
      <Dialog open={!!selectedOrder} onClose={() => setSelectedOrder(null)} maxWidth="max-w-4xl">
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
          <div className="py-4 space-y-4 text-xs">
            {/* M4 Governance Snapshot Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3">
              <div>
                <div className="text-[10px] uppercase text-slate-500 font-semibold">Supply Type</div>
                <div className="font-bold text-slate-900 mt-0.5">
                  {getSupplyTypeMeta(selectedOrder.supply_type).label}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-500 font-semibold">Place of Supply &amp; GSTIN</div>
                <div className="font-medium text-slate-900 mt-0.5">
                  {selectedOrder.place_of_supply_state || 'Standard'}{' '}
                  {selectedOrder.buyer_gstin ? `(${selectedOrder.buyer_gstin})` : ''}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-500 font-semibold">Verified Customer PO</div>
                <div className="font-mono font-bold text-slate-900 mt-0.5">
                  {selectedOrder.customer_po_number || 'Not recorded'}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-500 font-semibold">Logistics / Scope</div>
                <div className="font-medium text-slate-900 mt-0.5">
                  {(selectedOrder.delivery_mode || 'Site_Delivery').replace(/_/g, ' ')} ·{' '}
                  {(selectedOrder.installation_scope || 'AVO_Scope').replace(/_/g, ' ')}
                </div>
              </div>
            </div>

            {/* Line items with SO-07 Site Mapping */}
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <Table tableKey="sales_order_detail_items">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 text-center">#</TableHead>
                    <TableHead>Item &amp; SKU</TableHead>
                    <TableHead>Target Site (SO-07)</TableHead>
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
                      <TableCell>
                        <div className="font-medium text-slate-900">{item.product_name}</div>
                        <div className="font-mono text-[10px] text-slate-500">{item.sku}</div>
                      </TableCell>
                      <TableCell className="text-[11px] text-slate-600">
                        {item.target_site_code || item.target_site_name
                          ? `${item.target_site_code || ''} ${item.target_site_name || ''}`.trim()
                          : 'Central Pool'}
                      </TableCell>
                      <TableCell>{item.quantity}</TableCell>
                      <TableCell className="whitespace-nowrap">{formatCurrency(item.unit_price)}</TableCell>
                      <TableCell className="text-xs text-slate-500 whitespace-nowrap">
                        {item.tax_rate}% ({formatCurrency(item.tax_amount)})
                      </TableCell>
                      <TableCell className="text-right font-semibold whitespace-nowrap">
                        {formatCurrency(item.line_total)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* SO-08 Buyback & SO-09 Solar EPC */}
            {selectedOrder.buyback && (
              <div className="bg-teal-50 border border-teal-200 rounded-lg p-3 space-y-1">
                <div className="font-bold text-teal-900">
                  Reverse Logistics Buyback Commitment (SO-08)
                </div>
                <div className="text-teal-800">
                  Old Equipment: <strong>{selectedOrder.buyback.old_equipment_model}</strong> · Qty:{' '}
                  <strong>{selectedOrder.buyback.buyback_qty}</strong> · Scrap Credit:{' '}
                  <strong>{formatCurrency(selectedOrder.buyback.scrap_credit_amount)}</strong> · Custody:{' '}
                  <Badge variant="info">{selectedOrder.buyback.custody_status}</Badge>
                </div>
              </div>
            )}

            {selectedOrder.epc_milestones && selectedOrder.epc_milestones.length > 0 && (
              <div className="bg-orange-50 border border-orange-200 rounded-lg p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-orange-900">Solar EPC Milestones (SO-09)</span>
                  <span className="text-[11px] font-semibold text-orange-800">
                    {selectedOrder.cfo_epc_approved_by
                      ? `CFO Signed: ${selectedOrder.cfo_epc_approved_by}`
                      : 'Pending CFO Sign-off'}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {selectedOrder.epc_milestones.map((m, i) => (
                    <div key={i} className="bg-white border border-orange-200 rounded p-2">
                      <div className="font-bold text-orange-900">{m.percent}%</div>
                      <div className="font-medium text-slate-800 truncate">{m.stage}</div>
                      <div className="text-[10px] text-slate-500">{m.trigger_event}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* SO-10 CFO Override Cryptographic Audit Trail */}
            {selectedOrder.cfo_override_hash && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
                <div className="font-bold text-amber-900">
                  CFO Cryptographic Credit Override Recorded (SO-10)
                </div>
                <div className="text-amber-800">
                  Authorized by <strong>{selectedOrder.cfo_override_by_name}</strong>:{' '}
                  {selectedOrder.cfo_override_reason}
                </div>
                <div className="font-mono text-[10px] text-amber-700 break-all">
                  SHA-256 Signature: {selectedOrder.cfo_override_hash}
                </div>
              </div>
            )}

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
          {selectedOrder &&
            (selectedOrder.status === 'on_hold' || Boolean(selectedOrder.is_on_hold)) &&
            canCfoWriteOffClaims() && (
              <Button
                variant="destructive"
                onClick={() => {
                  setCfoError(null)
                  setCfoModalOrder(selectedOrder)
                }}
              >
                <KeyRound className="w-4 h-4 mr-1.5" />
                CFO Override
              </Button>
            )}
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
          {selectedOrder?.status === 'approved' && !selectedOrder.is_zero_value_opex && canGenerateInvoices() && (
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

      {/* SO-10 / SO-09 CFO Cryptographic Override Dialog */}
      <M4CfoOverrideDialog
        order={cfoModalOrder}
        isPending={cfoOverrideMutation.isPending}
        errorMessage={cfoError}
        onClose={() => {
          setCfoError(null)
          setCfoModalOrder(null)
        }}
        onSubmit={(orderId, reason) => cfoOverrideMutation.mutate({ orderId, reason })}
      />

      {/* SO-12 Manual SLA Hold / Release Dialog */}
      <M4PlaceHoldDialog
        mode={holdDialogState?.mode || null}
        order={holdDialogState?.order || null}
        isPending={placeHoldMutation.isPending || releaseHoldMutation.isPending}
        errorMessage={holdError}
        onClose={() => {
          setHoldError(null)
          setHoldDialogState(null)
        }}
        onSubmitPlace={(orderId, holdReason, holdNotes) =>
          placeHoldMutation.mutate({ orderId, holdReason, holdNotes })
        }
        onSubmitRelease={(orderId, poNum, notes) =>
          releaseHoldMutation.mutate({ orderId, poNum, notes })
        }
      />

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
                    <Select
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
                    </Select>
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
                    <Select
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
                    </Select>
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
