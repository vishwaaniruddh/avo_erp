import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Layers } from 'lucide-react'
import { salesOrderM4Api } from '@/api/services'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PaginationControls } from '@/components/ui/pagination'
import { formatCurrency, formatDate } from '@/lib/utils'
import { M4_ACCOUNTING_MATRIX, getSupplyTypeMeta } from './m4Constants'

import { Select } from '@/components/ui/searchable-select'
export function M4ZeroValueOpexTab() {
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const [supplyTypeFilter, setSupplyTypeFilter] = useState<string>('')

  const { data, isLoading } = useQuery({
    queryKey: ['sales-m4', 'opex-allocations', page, limit, supplyTypeFilter],
    queryFn: () =>
      salesOrderM4Api.getOpexAllocations({ page, limit, supply_type: supplyTypeFilter }),
  })

  return (
    <div className="space-y-6">
      {/* SO-13 Accounting Treatment Governance Matrix */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {M4_ACCOUNTING_MATRIX.map((card) => (
          <Card key={card.title}>
            <CardContent className="p-4 space-y-2">
              <span
                className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold border ${card.badgeClass}`}
              >
                {card.supplyType}
              </span>
              <h3 className="text-sm font-bold text-slate-900">{card.title}</h3>
              <p className="text-[11px] text-slate-600 leading-snug">
                <strong>Inventory:</strong> {card.stockEffect}
              </p>
              <p className="text-[11px] text-slate-600 leading-snug">
                <strong>GL / Invoice:</strong> {card.ledgerEffect}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Zero-Value & Opex Asset Allocation Ledger */}
      <Card>
        <CardHeader className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Layers className="w-4 h-4 text-purple-600" />
              Zero-Value &amp; Opex Asset Allocation Ledger (SO-13)
            </CardTitle>
            <CardDescription>
              Physical inventory depletion with ₹0.00 commercial top-line invoice and internal cost-value tracking
            </CardDescription>
          </div>
          <Select
            aria-label="Filter Opex Supply Type"
            value={supplyTypeFilter}
            onChange={(e) => {
              setSupplyTypeFilter(e.target.value)
              setPage(1)
            }}
            className="text-xs h-8 border-b border-zinc-300 bg-transparent focus:outline-none"
          >
            <option value="">All Opex Supply Types</option>
            <option value="Rental_Opex">Rental / Opex Deploy</option>
            <option value="Standby_Buffer">Standby / Buffer Loaner</option>
            <option value="Branch_Transfer">Branch Transfer</option>
          </Select>
        </CardHeader>

        <CardContent className="p-0">
          <Table tableKey="sales_m4_opex_ledger">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-center">#</TableHead>
                <TableHead>Order &amp; Type</TableHead>
                <TableHead>Customer / Site</TableHead>
                <TableHead>Product / SKU</TableHead>
                <TableHead className="text-center">Qty</TableHead>
                <TableHead className="text-right">Asset Value</TableHead>
                <TableHead className="text-right">Commercial</TableHead>
                <TableHead>Accounting Treatment</TableHead>
                <TableHead>Allocated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={9} className="h-28 text-center text-slate-500">
                    Loading Opex asset allocations...
                  </TableCell>
                </TableRow>
              ) : !data || data.data.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="h-28 text-center text-slate-500">
                    No zero-value Opex / Standby / Branch Transfer allocations recorded yet.
                  </TableCell>
                </TableRow>
              ) : (
                data.data.map((row, idx) => {
                  const st = getSupplyTypeMeta(row.supply_type)
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="text-center font-mono text-xs text-slate-400">
                        {(data.pagination.page - 1) * data.pagination.limit + idx + 1}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-mono font-bold text-blue-600">{row.order_number}</div>
                        <span className={`inline-flex mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${st.badgeClass}`}>
                          {st.label}
                        </span>
                      </TableCell>
                      <TableCell className="text-xs max-w-[170px]">
                        <div className="font-medium text-slate-900 truncate">{row.customer_name}</div>
                        {(row.target_site_code || row.target_site_name) && (
                          <div className="text-[10px] text-slate-500 truncate">
                            Site: {row.target_site_code} {row.target_site_name ? `(${row.target_site_name})` : ''}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs max-w-[180px]">
                        <div className="font-medium text-slate-900 truncate">{row.product_name}</div>
                        <div className="font-mono text-[10px] text-slate-500">{row.sku}</div>
                      </TableCell>
                      <TableCell className="text-center font-mono text-xs font-bold">{row.quantity}</TableCell>
                      <TableCell className="text-right font-semibold text-xs text-purple-800 whitespace-nowrap">
                        {formatCurrency(Number(row.unit_cost_value) * row.quantity)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-emerald-700 font-bold whitespace-nowrap">
                        {formatCurrency(row.commercial_invoice_value ?? 0)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">{row.accounting_treatment}</Badge>
                      </TableCell>
                      <TableCell className="text-[11px] text-slate-500 whitespace-nowrap">
                        {formatDate(row.allocated_at)}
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
  )
}
