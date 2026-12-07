import { useId, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Edit2,
  Package,
  Plus,
  Search,
  Tags,
  Trash2,
} from 'lucide-react'
import { inventoryApi } from '@/api/services'
import { useAuthStore } from '@/store/authStore'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PaginationControls } from '@/components/ui/pagination'
import { useClientPagination } from '@/hooks/useClientPagination'
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { ProductCategory } from '@/types'

import { Select } from '@/components/ui/searchable-select'
export function InventoryCategoriesPage() {
  const queryClient = useQueryClient()
  const baseId = useId()
  const { canManageProducts } = useAuthStore()

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'inactive'>('ALL')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editing, setEditing] = useState<ProductCategory | null>(null)

  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<'active' | 'inactive'>('active')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const { data: categories = [], isLoading } = useQuery<ProductCategory[]>({
    queryKey: ['inventory-categories'],
    queryFn: () => inventoryApi.getCategories(),
  })

  const filteredCategories = useMemo(() => {
    const term = search.trim().toLowerCase()
    return categories.filter((c) => {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false
      if (!term) return true
      return (
        c.name.toLowerCase().includes(term) ||
        (c.code || '').toLowerCase().includes(term) ||
        (c.description || '').toLowerCase().includes(term)
      )
    })
  }, [categories, search, statusFilter])

  const catPagination = useClientPagination(filteredCategories, 20)

  const stats = useMemo(() => {
    const total = categories.length
    const active = categories.filter((c) => c.status === 'active').length
    const inactive = total - active
    const linkedSkus = categories.reduce((sum, c) => sum + Number(c.product_count || 0), 0)
    return { total, active, inactive, linkedSkus }
  }, [categories])

  const showToast = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message })
    setTimeout(() => setFeedback(null), 4500)
  }

  const saveMutation = useMutation({
    mutationFn: (payload: { name: string; code?: string; description?: string; status: 'active' | 'inactive' }) =>
      editing
        ? inventoryApi.updateCategory(editing.id, payload)
        : inventoryApi.createCategory(payload),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['inventory-categories'] })
      queryClient.invalidateQueries({ queryKey: ['products'] })
      setIsModalOpen(false)
      setEditing(null)
      showToast('success', `Category "${saved.name}" saved cleanly.`)
    },
    onError: (err: any) => {
      showToast('error', err?.response?.data?.message || err?.message || 'Failed to save product category')
    },
  })

  const toggleStatusMutation = useMutation({
    mutationFn: (cat: ProductCategory) =>
      inventoryApi.updateCategory(cat.id, {
        status: cat.status === 'active' ? 'inactive' : 'active',
      }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['inventory-categories'] })
      showToast('success', `"${updated.name}" is now ${updated.status}.`)
    },
    onError: (err: any) => {
      showToast('error', err?.response?.data?.message || err?.message || 'Status update failed')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => inventoryApi.deleteCategory(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inventory-categories'] })
      showToast('success', 'Product category deleted.')
    },
    onError: (err: any) => {
      showToast('error', err?.response?.data?.message || err?.message || 'Cannot delete category')
    },
  })

  const openCreateModal = () => {
    setEditing(null)
    setName('')
    setCode('')
    setDescription('')
    setStatus('active')
    setIsModalOpen(true)
  }

  const openEditModal = (cat: ProductCategory) => {
    setEditing(cat)
    setName(cat.name)
    setCode(cat.code || '')
    setDescription(cat.description || '')
    setStatus(cat.status)
    setIsModalOpen(true)
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    saveMutation.mutate({
      name: name.trim(),
      code: code.trim() || undefined,
      description: description.trim() || undefined,
      status,
    })
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-900 flex items-center gap-2">
            <Tags className="w-5 h-5 text-zinc-800" />
            Product Category Master
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Centralized inventory category directory powering the Product Catalog dropdown (no manual typos)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/inventory/catalog">
            <Button variant="outline" size="sm" className="h-8 text-xs">
              <ClipboardList className="w-3.5 h-3.5 mr-1.5" />
              Product Catalog
            </Button>
          </Link>
          {canManageProducts() && (
            <Button size="sm" onClick={openCreateModal} className="h-8 text-xs">
              <Plus className="w-3.5 h-3.5 mr-1.5" />
              Add Category
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-lg text-xs flex items-center gap-2 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-zinc-500 uppercase tracking-wide">Total Categories</p>
              <p className="text-xl font-bold text-zinc-900 mt-0.5 font-mono">{stats.total}</p>
            </div>
            <Tags className="w-5 h-5 text-zinc-400" />
          </CardContent>
        </Card>
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-emerald-700 uppercase tracking-wide">Active</p>
              <p className="text-xl font-bold text-emerald-700 mt-0.5 font-mono">{stats.active}</p>
            </div>
            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
          </CardContent>
        </Card>
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-zinc-500 uppercase tracking-wide">Inactive</p>
              <p className="text-xl font-bold text-zinc-700 mt-0.5 font-mono">{stats.inactive}</p>
            </div>
            <AlertCircle className="w-5 h-5 text-zinc-400" />
          </CardContent>
        </Card>
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-medium text-zinc-500 uppercase tracking-wide">Catalog SKUs</p>
              <p className="text-xl font-bold text-zinc-900 mt-0.5 font-mono">{stats.linkedSkus}</p>
            </div>
            <Package className="w-5 h-5 text-zinc-400" />
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card className="border-zinc-200 shadow-2xs">
        <CardContent className="p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-zinc-400" />
            <Input
              type="search"
              placeholder="Search category name, code, or description..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-xs bg-zinc-50/60"
            />
          </div>
          <div className="flex items-center gap-1.5">
            {(['ALL', 'active', 'inactive'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer transition-colors ${
                  statusFilter === st
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-50'
                }`}
              >
                {st === 'ALL' ? 'All' : st === 'active' ? 'Active' : 'Inactive'}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Categories Table */}
      <Card className="border-zinc-200 shadow-2xs">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-center text-[11px]">#</TableHead>
                <TableHead className="text-[11px]">Category Name</TableHead>
                <TableHead className="text-[11px]">Code</TableHead>
                <TableHead className="text-[11px]">Description</TableHead>
                <TableHead className="text-[11px] text-right">Linked Products</TableHead>
                <TableHead className="text-[11px]">Status</TableHead>
                <TableHead className="text-[11px] text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8 text-xs text-zinc-500">
                    Loading product categories...
                  </TableCell>
                </TableRow>
              ) : filteredCategories.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8 text-xs text-zinc-500">
                    No product categories match your filter.
                  </TableCell>
                </TableRow>
              ) : (
                catPagination.paginatedItems.map((cat, idx) => (
                  <TableRow key={cat.id}>
                    <TableCell className="text-center font-mono text-[11px] text-zinc-400 w-10">
                      {catPagination.offset + idx + 1}
                    </TableCell>
                    <TableCell className="text-xs font-semibold text-zinc-900">{cat.name}</TableCell>
                    <TableCell className="text-xs font-mono text-zinc-600">{cat.code || '—'}</TableCell>
                    <TableCell className="text-xs text-zinc-500 max-w-md truncate" title={cat.description || undefined}>
                      {cat.description || '—'}
                    </TableCell>
                    <TableCell className="text-xs font-mono text-right font-semibold text-zinc-800">
                      {cat.product_count ?? 0}
                    </TableCell>
                    <TableCell>
                      <Badge variant={cat.status === 'active' ? 'success' : 'secondary'}>
                        {cat.status.toUpperCase()}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right space-x-1 whitespace-nowrap">
                      {canManageProducts() && (
                        <>
                          <Button variant="outline" size="sm" className="h-7 px-2 text-[11px]" onClick={() => openEditModal(cat)}>
                            <Edit2 className="w-3 h-3 mr-1" /> Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-[11px]"
                            onClick={() => toggleStatusMutation.mutate(cat)}
                          >
                            {cat.status === 'active' ? 'Deactivate' : 'Activate'}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0 text-rose-600 hover:bg-rose-50"
                            disabled={(cat.product_count ?? 0) > 0}
                            title={
                              (cat.product_count ?? 0) > 0
                                ? 'Cannot delete category with linked products'
                                : 'Delete category'
                            }
                            onClick={() => {
                              if (confirm(`Delete category "${cat.name}"?`)) {
                                deleteMutation.mutate(cat.id)
                              }
                            }}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        {catPagination.totalItems > 0 && (
          <PaginationControls
            currentPage={catPagination.currentPage}
            totalPages={catPagination.totalPages}
            totalItems={catPagination.totalItems}
            limit={catPagination.limit}
            onPageChange={catPagination.setPage}
            onLimitChange={catPagination.setLimit}
          />
        )}
      </Card>

      {/* Create / Edit Category Modal */}
      <Dialog open={isModalOpen} onClose={() => setIsModalOpen(false)} maxWidth="max-w-md" ariaLabel="Product category form">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit Category: ${editing.name}` : 'Add Product Category'}</DialogTitle>
          <DialogDescription>
            {editing
              ? 'Renaming a category automatically updates linked products in the catalog.'
              : 'Create a reusable product category for the Inventory Product Catalog dropdown.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3.5 py-3">
          <div>
            <Label htmlFor={`${baseId}-name`} className="text-xs font-semibold">Category Name *</Label>
            <Input
              id={`${baseId}-name`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Solar Inverters"
              className="mt-1 h-8 text-xs"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={`${baseId}-code`} className="text-xs font-semibold">Short Code</Label>
              <Input
                id={`${baseId}-code`}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. SLR"
                className="mt-1 h-8 text-xs font-mono"
              />
            </div>
            <div>
              <Label htmlFor={`${baseId}-status`} className="text-xs font-semibold">Status</Label>
              <Select
                id={`${baseId}-status`}
                value={status}
                onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
                className="mt-1 h-8 w-full px-2 text-xs rounded-md border border-zinc-200 bg-white"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor={`${baseId}-desc`} className="text-xs font-semibold">Description</Label>
            <Input
              id={`${baseId}-desc`}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief scope of products under this category"
              className="mt-1 h-8 text-xs"
            />
          </div>
          <DialogFooter className="pt-2 border-t border-zinc-100">
            <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={saveMutation.isPending}>
              {editing ? 'Save Changes' : 'Create Category'}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  )
}
