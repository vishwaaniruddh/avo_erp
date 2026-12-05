import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  Plus,
  Search,
  AlertCircle,
  AlertTriangle,
  SlidersHorizontal,
  Trash2,
  CheckCircle2,
  History,
  ArrowRight,
  X,
  Download,
} from 'lucide-react'
import { inventoryApi, productApi } from '@/api/services'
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
import type { PaginatedResult, Product, ProductCategory } from '@/types'

const productSchema = z.object({
  sku: z.string().min(2, 'SKU must be at least 2 chars').toUpperCase(),
  name: z.string().min(2, 'Name is required'),
  category: z.string().min(2, 'Category is required'),
  description: z.string().optional(),
  cost_price: z.coerce.number().min(0, 'Cost price cannot be negative'),
  selling_price: z.coerce.number().min(0, 'Selling price cannot be negative'),
  tax_rate: z.coerce.number().min(0).max(100, 'Tax rate must be 0-100%'),
  stock_quantity: z.coerce.number().int().min(0, 'Stock cannot be negative'),
  reorder_level: z.coerce.number().int().min(0),
  unit: z.string().min(1, 'Unit is required'),
})

type ProductFormValues = z.infer<typeof productSchema>

export function Products() {
  const queryClient = useQueryClient()
  const { canManageProducts, canDeleteProducts } = useAuthStore()
  const siteSettings = useSiteSettingsStore((s) => s.settings)
  const currencySymbol = siteSettings.currency_symbol || '₹'

  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(10)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('ALL')
  const [stockFilter, setStockFilter] = useState('ALL')
  const [unitFilter, setUnitFilter] = useState('ALL')
  const [sortOrder, setSortOrder] = useState('id_asc')
  const [isExporting, setIsExporting] = useState(false)

  const hasActiveFilters =
    search.trim() !== '' ||
    categoryFilter !== 'ALL' ||
    stockFilter !== 'ALL' ||
    unitFilter !== 'ALL' ||
    sortOrder !== 'id_asc'

  const clearFilters = () => {
    setSearch('')
    setCategoryFilter('ALL')
    setStockFilter('ALL')
    setUnitFilter('ALL')
    setSortOrder('id_asc')
    setPage(1)
  }

  const handleExportCsv = async () => {
    try {
      setIsExporting(true)
      const rows = (await productApi.getAll({
        all: true,
        search,
        category: categoryFilter !== 'ALL' ? categoryFilter : undefined,
        stock_status: stockFilter !== 'ALL' ? stockFilter : undefined,
        unit: unitFilter !== 'ALL' ? unitFilter : undefined,
        sort: sortOrder,
      })) as Product[]

      if (!Array.isArray(rows) || rows.length === 0) {
        setFeedback({ type: 'error', message: 'No matching products to export.' })
        setTimeout(() => setFeedback(null), 3000)
        return
      }

      const escapeCsv = (val: unknown) => {
        const str = String(val ?? '')
        return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str
      }

      const headers = [
        'SKU',
        'Product Name',
        'Description',
        'Category',
        'Cost Price',
        'Selling Price',
        'Tax Rate (%)',
        'Stock Quantity',
        'Reorder Level',
        'Unit',
      ]
      const lines = [
        headers.map(escapeCsv).join(','),
        ...rows.map((p) =>
          [
            p.sku,
            p.name,
            p.description ?? '',
            p.category,
            p.cost_price,
            p.selling_price,
            p.tax_rate,
            p.stock_quantity,
            p.reorder_level,
            p.unit,
          ]
            .map(escapeCsv)
            .join(',')
        ),
      ]

      const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `avo_product_catalog_${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to export products.' })
    } finally {
      setIsExporting(false)
    }
  }

  // Modals state
  const [isAddOpen, setIsAddOpen] = useState(false)
  const [isAddCategoryOpen, setIsAddCategoryOpen] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [newCategoryCode, setNewCategoryCode] = useState('')
  const [newCategoryDescription, setNewCategoryDescription] = useState('')
  const [categoryFormError, setCategoryFormError] = useState<string | null>(null)
  const [stockModalProduct, setStockModalProduct] = useState<Product | null>(null)
  const [stockDelta, setStockDelta] = useState<string>('')
  const [stockReason, setStockReason] = useState<string>('')
  const [stockWarehouseId, setStockWarehouseId] = useState<string>('')
  const [stockMovementType, setStockMovementType] = useState<string>('MANUAL_ADJUSTMENT')
  const [stockReferenceId, setStockReferenceId] = useState<string>('')
  const [auditModalProduct, setAuditModalProduct] = useState<Product | null>(null)

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Fetch paginated products (React: Display controls, PHP: Fetch records)
  const { data, isLoading } = useQuery({
    queryKey: ['products', page, limit, search, categoryFilter, stockFilter, unitFilter, sortOrder],
    queryFn: () =>
      productApi.getAll({
        page,
        limit,
        search,
        category: categoryFilter !== 'ALL' ? categoryFilter : undefined,
        stock_status: stockFilter !== 'ALL' ? stockFilter : undefined,
        unit: unitFilter !== 'ALL' ? unitFilter : undefined,
        sort: sortOrder,
      }) as Promise<PaginatedResult<Product>>,
  })

  const { data: warehouses = [] } = useQuery({
    queryKey: ['inventory-warehouses'],
    queryFn: inventoryApi.getWarehouses,
  })

  const { data: productCategories = [] } = useQuery({
    queryKey: ['inventory-categories', 'active'],
    queryFn: () => inventoryApi.getCategories({ status: 'active' }),
  })

  const { data: auditTimeline, isLoading: loadingAuditTimeline } = useQuery({
    queryKey: ['product-audit-timeline', auditModalProduct?.id],
    queryFn: () => productApi.getAuditTimeline(auditModalProduct!.id),
    enabled: !!auditModalProduct?.id,
  })

  // Create Product Mutation
  const createMutation = useMutation({
    mutationFn: productApi.create,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] })
      setIsAddOpen(false)
      reset()
      setFeedback({ type: 'success', message: 'Product created successfully!' })
      setTimeout(() => setFeedback(null), 4000)
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: err.message || 'Failed to create product' })
    },
  })

  // Create Product Category Mutation (from Register New Product modal)
  const createCategoryMutation = useMutation({
    mutationFn: inventoryApi.createCategory,
    onSuccess: async (created) => {
      queryClient.setQueryData<ProductCategory[]>(['inventory-categories', 'active'], (prev = []) => {
        if (prev.some((c) => c.id === created.id || c.name.toLowerCase() === created.name.toLowerCase())) {
          return prev
        }
        return [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
      })
      await queryClient.invalidateQueries({ queryKey: ['inventory-categories'] })
      setValue('category', created.name, { shouldValidate: true, shouldDirty: true })
      setIsAddCategoryOpen(false)
      setNewCategoryName('')
      setNewCategoryCode('')
      setNewCategoryDescription('')
      setCategoryFormError(null)
    },
    onError: (err: any) => {
      setCategoryFormError(err?.response?.data?.message || err.message || 'Failed to create category')
    },
  })

  // Adjust Stock Mutation (Stock availability: React display, PHP verify/update)
  const stockMutation = useMutation({
    mutationFn: ({
      id,
      delta,
      reason,
      meta,
    }: {
      id: number
      delta: number
      reason: string
      meta?: {
        warehouse_id?: number | null
        movement_type?: string
        reference_id?: string
      }
    }) => productApi.adjustStock(id, delta, reason, meta),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] })
      queryClient.invalidateQueries({ queryKey: ['inventory-bins'] })
      queryClient.invalidateQueries({ queryKey: ['inventory-audit-ledger'] })
      queryClient.invalidateQueries({ queryKey: ['inventory-audit-reconciliation'] })
      queryClient.invalidateQueries({ queryKey: ['product-audit-timeline'] })
      setStockModalProduct(null)
      setFeedback({ type: 'success', message: 'Product stock adjusted and logged into Inventory Audit Engine!' })
      setTimeout(() => setFeedback(null), 4000)
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: err?.response?.data?.message || err.message || 'Failed to adjust stock' })
    },
  })

  // Delete Mutation (Casbin enforced)
  const deleteMutation = useMutation({
    mutationFn: productApi.delete,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] })
      setFeedback({ type: 'success', message: 'Product deleted successfully' })
      setTimeout(() => setFeedback(null), 4000)
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: err.message || 'Failed to delete product (RBAC blocked)' })
    },
  })

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm<ProductFormValues>({
    resolver: zodResolver(productSchema) as any,
    defaultValues: {
      category: '',
      tax_rate: 18,
      stock_quantity: 0,
      reorder_level: 0,
      unit: '',
    },
  })

  const onAddSubmit = (values: ProductFormValues) => {
    createMutation.mutate(values)
  }

  const handleStockAdjustment = () => {
    if (!stockModalProduct) return
    if (!stockReason.trim()) {
      setFeedback({ type: 'error', message: 'Audit Adjustment Reason is mandatory for inventory traceability.' })
      return
    }
    stockMutation.mutate({
      id: stockModalProduct.id,
      delta: Number(stockDelta),
      reason: stockReason.trim(),
      meta: {
        warehouse_id: stockWarehouseId ? Number(stockWarehouseId) : null,
        movement_type: stockMovementType,
        reference_id: stockReferenceId.trim() || undefined,
      },
    })
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Inventory & Product Catalog</h1>
          <p className="text-sm text-slate-500">
            Real-time stock tracking with PHP authoritative stock verification and Casbin RBAC access control
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/inventory/audit">
            <Button variant="outline">
              <History className="w-4 h-4 mr-2" />
              Inventory Audit Engine
            </Button>
          </Link>
          {canManageProducts() && (
            <Button onClick={() => setIsAddOpen(true)}>
              <Plus className="w-4 h-4 mr-2" />
              Add New Product
            </Button>
          )}
        </div>
      </div>

      {/* Feedback banner */}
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
        <CardContent className="p-3.5">
          <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <Input
                type="text"
                aria-label="Search products"
                placeholder="Search SKU, Name, Make, Category..."
                className="pl-9 h-9"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setPage(1)
                }}
              />
            </div>

            <select
              aria-label="Filter by category"
              className="h-9 lg:w-48 shrink-0 rounded-none border-0 border-b border-zinc-300 bg-transparent px-1 text-sm focus:outline-none focus:border-zinc-900 transition-colors"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value)
                setPage(1)
              }}
            >
              <option value="ALL">All Categories</option>
              {productCategories.map((cat) => (
                <option key={cat.id} value={cat.name}>
                  {cat.name}
                  {typeof cat.product_count === 'number' ? ` (${cat.product_count})` : ''}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by stock status"
              className="h-9 lg:w-36 shrink-0 rounded-none border-0 border-b border-zinc-300 bg-transparent px-1 text-sm focus:outline-none focus:border-zinc-900 transition-colors"
              value={stockFilter}
              onChange={(e) => {
                setStockFilter(e.target.value)
                setPage(1)
              }}
            >
              <option value="ALL">All Stock Status</option>
              <option value="in_stock">In Stock</option>
              <option value="low_stock">Low Stock</option>
              <option value="out_of_stock">Out of Stock</option>
            </select>

            <select
              aria-label="Filter by unit"
              className="h-9 lg:w-28 shrink-0 rounded-none border-0 border-b border-zinc-300 bg-transparent px-1 text-sm focus:outline-none focus:border-zinc-900 transition-colors"
              value={unitFilter}
              onChange={(e) => {
                setUnitFilter(e.target.value)
                setPage(1)
              }}
            >
              <option value="ALL">All Units</option>
              <option value="unit">unit</option>
              <option value="pcs">pcs</option>
              <option value="service">service</option>
              <option value="license">license</option>
            </select>

            <select
              aria-label="Sort products"
              className="h-9 lg:w-36 shrink-0 rounded-none border-0 border-b border-zinc-300 bg-transparent px-1 text-sm focus:outline-none focus:border-zinc-900 transition-colors"
              value={sortOrder}
              onChange={(e) => {
                setSortOrder(e.target.value)
                setPage(1)
              }}
            >
              <option value="id_asc">Sort: Default</option>
              <option value="name_asc">Name (A → Z)</option>
              <option value="name_desc">Name (Z → A)</option>
              <option value="stock_desc">Stock (High → Low)</option>
              <option value="stock_asc">Stock (Low → High)</option>
              <option value="price_desc">Price (High → Low)</option>
              <option value="price_asc">Price (Low → High)</option>
            </select>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9 px-2.5 shrink-0"
                onClick={clearFilters}
                title="Clear all filters"
              >
                <X className="w-4 h-4 mr-1" />
                Clear
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Table Summary & Export Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
        <div className="text-sm text-slate-600">
          {data ? (
            <>
              Total Table Count:{' '}
              <span className="font-semibold text-slate-900">{data.pagination.total}</span>{' '}
              {hasActiveFilters ? 'matching products' : 'products'}
            </>
          ) : (
            <span>Loading catalog count...</span>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleExportCsv}
          disabled={isExporting || isLoading || !data || data.pagination.total === 0}
        >
          <Download className="w-4 h-4 mr-2" />
          {isExporting ? 'Exporting...' : 'Export CSV'}
        </Button>
      </div>

      {/* Products Table */}
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-center">#</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead>Product Name</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Cost / Price</TableHead>
                <TableHead>Tax Rate</TableHead>
                <TableHead>Stock Availability (React Display)</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-32 text-center text-slate-500">
                    Fetching records from backend...
                  </TableCell>
                </TableRow>
              ) : !data || data.data.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-32 text-center text-slate-500">
                    No products found.
                  </TableCell>
                </TableRow>
              ) : (
                data.data.map((product, idx) => {
                  const isLow = product.stock_quantity <= product.reorder_level
                  const isOut = product.stock_quantity <= 0

                  return (
                    <TableRow key={product.id}>
                      <TableCell className="text-center font-mono text-xs text-slate-400 w-10">
                        {(data.pagination.page - 1) * data.pagination.limit + idx + 1}
                      </TableCell>
                      <TableCell className="font-mono text-xs font-semibold text-slate-900">
                        {product.sku}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium text-slate-900">{product.name}</div>
                        {product.description && (
                          <div className="text-xs text-slate-400 truncate max-w-xs">{product.description}</div>
                        )}
                      </TableCell>
                      <TableCell>
                        <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                          {product.category}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="text-sm font-semibold text-slate-900">
                          {formatCurrency(product.selling_price)}
                        </div>
                        <div className="text-xs text-slate-400">Cost: {formatCurrency(product.cost_price)}</div>
                      </TableCell>
                      <TableCell className="font-medium text-slate-700">{product.tax_rate}%</TableCell>
                      <TableCell>
                        {isOut ? (
                          <Badge variant="destructive">OUT OF STOCK</Badge>
                        ) : isLow ? (
                          <Badge variant="warning">
                            LOW: {product.stock_quantity} {product.unit}
                          </Badge>
                        ) : (
                          <Badge variant="success">
                            IN STOCK: {product.stock_quantity} {product.unit}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right space-x-1 whitespace-nowrap">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setAuditModalProduct(product)}
                        >
                          <History className="w-3.5 h-3.5 mr-1" />
                          Stock Audit
                        </Button>
                        {canManageProducts() && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setStockModalProduct(product)
                              setStockDelta('')
                              setStockReason('')
                              setStockWarehouseId('')
                              setStockMovementType('MANUAL_ADJUSTMENT')
                              setStockReferenceId('')
                            }}
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5 mr-1" />
                            Adjust Stock
                          </Button>
                        )}
                        {canDeleteProducts() && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                            onClick={() => {
                              if (confirm(`Are you sure you want to delete SKU ${product.sku}?`)) {
                                deleteMutation.mutate(product.id)
                              }
                            }}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      {/* Adjust Stock Modal */}
      <Dialog open={!!stockModalProduct} onClose={() => setStockModalProduct(null)} maxWidth="max-w-md">
        <DialogHeader>
          <DialogTitle>Adjust Stock: {stockModalProduct?.name}</DialogTitle>
          <DialogDescription>
            Current Stock: <span className="font-bold text-slate-900">{stockModalProduct?.stock_quantity} {stockModalProduct?.unit}</span>.
            Every change writes an immutable Inventory Audit Engine movement record.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3.5 py-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Movement / Reason Category *</Label>
              <select
                value={stockMovementType}
                onChange={(e) => setStockMovementType(e.target.value)}
                className="w-full h-9 px-1 text-xs border-0 border-b border-zinc-300 rounded-none bg-transparent focus:outline-none focus:border-zinc-900 transition-colors"
              >
                <option value="MANUAL_ADJUSTMENT">Manual Stock Adjustment</option>
                <option value="GRN_INWARD">GRN / Purchase Inward (+)</option>
                <option value="DISPATCH_OUTWARD">Physical Dispatch Outward (-)</option>
                <option value="DAMAGE_WRITE_OFF">Damage / Shrinkage Write-Off (-)</option>
                <option value="PHYSICAL_AUDIT_COUNT">Cycle Count Reconciliation (+/-)</option>
                <option value="SALES_RETURN">Customer / RMA Return (+)</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Warehouse Hub (Bin Sync)</Label>
              <select
                value={stockWarehouseId}
                onChange={(e) => setStockWarehouseId(e.target.value)}
                className="w-full h-9 px-1 text-xs border-0 border-b border-zinc-300 rounded-none bg-transparent focus:outline-none focus:border-zinc-900 transition-colors"
              >
                <option value="">Catalog Pool Only</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Stock Delta (+/- Qty) *</Label>
              <Input
                type="number"
                value={stockDelta}
                onChange={(e) => setStockDelta(e.target.value)}
                placeholder="e.g. -10 or +25"
              />
              <p className="text-[11px] text-slate-500">
                New Stock:{' '}
                <strong className="text-slate-900">
                  {(stockModalProduct?.stock_quantity ?? 0) + (Number(stockDelta) || 0)} {stockModalProduct?.unit}
                </strong>
              </p>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Reference # (PO / DSP / Ticket)</Label>
              <Input
                type="text"
                value={stockReferenceId}
                onChange={(e) => setStockReferenceId(e.target.value)}
                placeholder="e.g. PO-2026-041 or DSP-..."
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Mandatory Audit Reason / Justification *</Label>
            <Input
              type="text"
              value={stockReason}
              onChange={(e) => setStockReason(e.target.value)}
              placeholder="Explain why units came in or went out (who, where, why)"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setStockModalProduct(null)}>
            Cancel
          </Button>
          <Button
            onClick={handleStockAdjustment}
            disabled={!stockDelta || Number(stockDelta) === 0 || !stockReason.trim()}
            isLoading={stockMutation.isPending}
          >
            Confirm Audited Adjustment
          </Button>
        </DialogFooter>
      </Dialog>

      {/* Per-SKU Stock Audit & Movement History Modal */}
      <Dialog open={!!auditModalProduct} onClose={() => setAuditModalProduct(null)} maxWidth="max-w-4xl">
        <DialogHeader>
          <div className="flex items-center justify-between gap-3 pr-6">
            <div>
              <DialogTitle>
                Stock Audit Trail: {auditModalProduct?.sku} — {auditModalProduct?.name}
              </DialogTitle>
              <DialogDescription>
                Complete movement ledger (where units came from, where they went, reason, and actor) + warehouse bin balance.
              </DialogDescription>
            </div>
            <Link to="/inventory/audit">
              <Button size="sm" variant="outline" className="h-7 text-xs shrink-0">
                Open Full Audit Engine
              </Button>
            </Link>
          </div>
        </DialogHeader>

        {loadingAuditTimeline ? (
          <div className="py-10 text-center text-xs text-slate-500">Loading product stock audit trail...</div>
        ) : auditTimeline ? (
          <div className="space-y-4 py-3 text-xs">
            {/* Reconciliation Alert / Status Bar */}
            <div
              className={`p-3 rounded-lg border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 ${
                auditTimeline.reconciliation.is_reconciled
                  ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {auditTimeline.reconciliation.is_reconciled ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                )}
                <span>
                  Catalog Stock: <strong className="font-mono">{auditTimeline.reconciliation.catalog_stock}</strong> {auditTimeline.product.unit} · Sum of Warehouse GOOD_STOCK Bins:{' '}
                  <strong className="font-mono">{auditTimeline.reconciliation.bin_good_stock_total}</strong> {auditTimeline.product.unit}
                  {!auditTimeline.reconciliation.is_reconciled && (
                    <>
                      {' '}
                      · <strong className="text-rose-700 font-mono">
                        Variance: {auditTimeline.reconciliation.variance > 0 ? `+${auditTimeline.reconciliation.variance}` : auditTimeline.reconciliation.variance}
                      </strong>
                    </>
                  )}
                </span>
              </div>
              {!auditTimeline.reconciliation.is_reconciled && (
                <Link to="/inventory/audit" className="text-xs font-semibold underline text-amber-950 shrink-0">
                  Reconcile in Audit Engine →
                </Link>
              )}
            </div>

            {/* Warehouse Bin Distribution */}
            {auditTimeline.bins.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {auditTimeline.bins.map((b) => (
                  <div key={b.id} className="border border-slate-200 rounded-md p-2 bg-slate-50/70">
                    <div className="font-medium text-slate-900 truncate">{b.warehouse_name}</div>
                    <div className="flex items-center justify-between mt-1">
                      <span className="font-mono text-[10px] text-slate-500">{b.bin_type}</span>
                      <span className="font-mono font-bold text-slate-900">{b.quantity}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Chronological Movement Table */}
            <div className="border border-slate-200 rounded-lg overflow-hidden max-h-[360px] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8 text-center text-[11px]">#</TableHead>
                    <TableHead className="text-[11px]">Date &amp; MV#</TableHead>
                    <TableHead className="text-[11px]">Qty / Direction</TableHead>
                    <TableHead className="text-[11px] text-center">Before → After</TableHead>
                    <TableHead className="text-[11px]">From Where → Where Gone</TableHead>
                    <TableHead className="text-[11px]">Reason &amp; Ref</TableHead>
                    <TableHead className="text-[11px]">By</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {auditTimeline.movements.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-xs text-slate-500">
                        No stock movements recorded yet for this SKU.
                      </TableCell>
                    </TableRow>
                  ) : (
                    auditTimeline.movements.map((m, idx) => (
                      <TableRow key={m.id}>
                        <TableCell className="text-center font-mono text-[11px] text-slate-400">{idx + 1}</TableCell>
                        <TableCell className="text-xs whitespace-nowrap">
                          <div className="font-mono font-semibold text-slate-900">{m.movement_number}</div>
                          <div className="text-[10px] text-slate-500">{formatDate(m.created_at)}</div>
                        </TableCell>
                        <TableCell className="text-xs whitespace-nowrap">
                          <span
                            className={`inline-flex px-1.5 py-0.5 rounded border font-mono text-[10px] font-bold ${
                              m.direction === 'IN'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : m.direction === 'OUT'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-blue-50 text-blue-700 border-blue-200'
                            }`}
                          >
                            {m.direction === 'IN' ? `+${m.moved_qty}` : m.direction === 'OUT' ? `-${m.moved_qty}` : `⇄ ${m.moved_qty}`} {m.direction}
                          </span>
                          <div className="text-[10px] text-slate-500 mt-0.5">{m.movement_type}</div>
                        </TableCell>
                        <TableCell className="text-xs text-center font-mono whitespace-nowrap">
                          {m.stock_before === 0 && m.stock_after === 0 ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <>
                              <span className="text-slate-500">{m.stock_before}</span>
                              <ArrowRight className="w-3 h-3 inline mx-1 text-slate-400" />
                              <strong className="text-slate-900">{m.stock_after}</strong>
                            </>
                          )}
                        </TableCell>
                        <TableCell className="text-xs max-w-[210px]">
                          <div className="text-[11px] text-slate-500 truncate" title={m.source_location}>
                            From: <span className="text-slate-800">{m.source_location}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate" title={m.destination_location}>
                            To: <span className="text-slate-900 font-medium">{m.destination_location}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs max-w-[200px]">
                          <div className="text-slate-800">{m.reason}</div>
                          {m.reference_id && (
                            <div className="text-[10px] font-mono text-slate-500">Ref: {m.reference_id}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs whitespace-nowrap">
                          <div className="font-medium text-slate-900">{m.performed_by_name}</div>
                          <div className="text-[10px] text-slate-500 uppercase">{m.performed_by_role}</div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={() => setAuditModalProduct(null)}>
            Close
          </Button>
        </DialogFooter>
      </Dialog>

      {/* Add Product Modal */}
      <Dialog open={isAddOpen} onClose={() => setIsAddOpen(false)} maxWidth="max-w-xl">
        <DialogHeader>
          <DialogTitle>Register New Product</DialogTitle>
          <DialogDescription>Create a new catalog item with pricing, tax rate and initial stock</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onAddSubmit)} className="space-y-4 py-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label>SKU Code</Label>
              <Input placeholder="e.g. HD-RAM-32GB" error={errors.sku?.message} {...register('sku')} />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label>Category *</Label>
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFormError(null)
                    setIsAddCategoryOpen(true)
                  }}
                  className="text-[11px] text-blue-600 hover:underline font-medium"
                >
                  + Add Category
                </button>
              </div>
              <select
                aria-label="Product Category"
                className="w-full h-8 px-1 text-xs rounded-none border-0 border-b border-zinc-300 bg-transparent focus:outline-none focus:border-zinc-900 transition-colors"
                {...register('category')}
              >
                <option value="">-- Select Category --</option>
                {productCategories.map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name}{cat.code ? ` (${cat.code})` : ''}
                  </option>
                ))}
              </select>
              {errors.category?.message && (
                <p className="text-xs text-rose-600">{errors.category.message}</p>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <Label>Product Name</Label>
            <Input placeholder="Enterprise Product Description" error={errors.name?.message} {...register('name')} />
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-1">
              <Label>Cost Price ({currencySymbol})</Label>
              <Input type="number" step="0.01" error={errors.cost_price?.message} {...register('cost_price')} />
            </div>
            <div className="space-y-1">
              <Label>Selling Price ({currencySymbol})</Label>
              <Input type="number" step="0.01" error={errors.selling_price?.message} {...register('selling_price')} />
            </div>
            <div className="space-y-1">
              <Label>Tax Rate (%)</Label>
              <Input type="number" step="0.1" placeholder={String(siteSettings.default_tax_rate ?? 18)} error={errors.tax_rate?.message} {...register('tax_rate')} />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-1">
              <Label>Initial Stock</Label>
              <Input type="number" error={errors.stock_quantity?.message} {...register('stock_quantity')} />
            </div>
            <div className="space-y-1">
              <Label>Reorder Level</Label>
              <Input type="number" error={errors.reorder_level?.message} {...register('reorder_level')} />
            </div>
            <div className="space-y-1">
              <Label>Unit of Measure</Label>
              <Input placeholder="pcs, unit, box" error={errors.unit?.message} {...register('unit')} />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Save Product
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Quick Add Category Modal */}
      <Dialog
        open={isAddCategoryOpen}
        onClose={() => {
          setIsAddCategoryOpen(false)
          setCategoryFormError(null)
        }}
        maxWidth="max-w-md"
      >
        <DialogHeader>
          <DialogTitle>Add Product Category</DialogTitle>
          <DialogDescription>Create a new category and auto-select it for this product</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const trimmedName = newCategoryName.trim()
            if (!trimmedName) {
              setCategoryFormError('Category name is required.')
              return
            }
            setCategoryFormError(null)
            createCategoryMutation.mutate({
              name: trimmedName,
              code: newCategoryCode.trim() || undefined,
              description: newCategoryDescription.trim() || undefined,
              status: 'active',
            })
          }}
          className="space-y-4 py-4"
        >
          {categoryFormError && (
            <div className="p-2.5 rounded-md text-xs bg-rose-50 text-rose-700 border border-rose-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{categoryFormError}</span>
            </div>
          )}

          <div className="space-y-1">
            <Label>Category Name *</Label>
            <Input
              placeholder="e.g. Rack Enclosures"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              autoFocus
            />
          </div>

          <div className="space-y-1">
            <Label>Category Code (Optional)</Label>
            <Input
              placeholder="e.g. RACK (auto-generated if blank)"
              value={newCategoryCode}
              onChange={(e) => setNewCategoryCode(e.target.value.toUpperCase())}
            />
          </div>

          <div className="space-y-1">
            <Label>Description (Optional)</Label>
            <Input
              placeholder="Short description of this category"
              value={newCategoryDescription}
              onChange={(e) => setNewCategoryDescription(e.target.value)}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsAddCategoryOpen(false)
                setCategoryFormError(null)
              }}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={createCategoryMutation.isPending}>
              Create & Select
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  )
}
