import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { Button } from './button'

import { Select } from './searchable-select'
interface PaginationProps {
  currentPage: number
  totalPages: number
  totalItems: number
  limit: number
  onPageChange: (page: number) => void
  onLimitChange?: (limit: number) => void
}

const ALLOWED_LIMITS = [5, 10, 15, 20] as const

function buildPageItems(currentPage: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1)
  }

  const tailStart = totalPages - 2
  const windowStart = Math.max(1, currentPage - 1)
  const windowEnd = windowStart + 2

  // When the active window reaches or nearly meets the last 3 pages, show trailing 6 pages seamlessly
  if (tailStart - windowEnd <= 2) {
    const start = Math.max(1, totalPages - 5)
    return Array.from({ length: totalPages - start + 1 }, (_, i) => start + i)
  }

  return [
    windowStart,
    windowStart + 1,
    windowStart + 2,
    'ellipsis',
    tailStart,
    tailStart + 1,
    totalPages,
  ]
}

export function PaginationControls({
  currentPage,
  totalPages,
  totalItems,
  limit,
  onPageChange,
  onLimitChange,
}: PaginationProps) {
  const safeTotalPages = Math.max(1, totalPages)
  const safePage = Math.min(Math.max(1, currentPage), safeTotalPages)
  const safeLimit = Math.min(20, Math.max(1, limit))

  const startItem = totalItems === 0 ? 0 : (safePage - 1) * safeLimit + 1
  const endItem = Math.min(safePage * safeLimit, totalItems)
  const pageItems = buildPageItems(safePage, safeTotalPages)

  return (
    <div className="flex flex-col lg:flex-row items-center justify-between gap-3 py-3 px-4 border-t border-slate-700 bg-slate-800 text-slate-300">
      <div className="text-xs sm:text-sm text-slate-300">
        Showing <span className="font-semibold text-white">{startItem}</span> to{' '}
        <span className="font-semibold text-white">{endItem}</span> of{' '}
        <span className="font-semibold text-white">{totalItems.toLocaleString('en-IN')}</span> results
      </div>

      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {onLimitChange && (
          <div className="flex items-center space-x-2 mr-3">
            <span className="text-xs text-slate-300">Per page:</span>
            <Select
              aria-label="Records per page"
              value={ALLOWED_LIMITS.includes(safeLimit as any) ? safeLimit : 20}
              onChange={(e) => onLimitChange(Math.min(20, Number(e.target.value)))}
              className="w-16 h-7 text-xs border-0 border-b border-slate-500 rounded-none px-1.5 py-1 bg-slate-800 text-slate-100 focus:outline-none focus:border-white"
            >
              {ALLOWED_LIMITS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </Select>
          </div>
        )}

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs border-slate-600 bg-slate-700/60 text-slate-100 hover:bg-slate-700 hover:text-white disabled:opacity-40"
          onClick={() => onPageChange(1)}
          disabled={safePage <= 1}
        >
          <ChevronsLeft className="w-3.5 h-3.5 mr-0.5" />
          First
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs border-slate-600 bg-slate-700/60 text-slate-100 hover:bg-slate-700 hover:text-white disabled:opacity-40"
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
        >
          <ChevronLeft className="w-3.5 h-3.5 mr-0.5" />
          Prev
        </Button>

        <div className="flex items-center gap-1 px-1">
          {pageItems.map((item, idx) =>
            item === 'ellipsis' ? (
              <span key={`ellipsis-${idx}`} className="px-1.5 text-xs text-slate-400 select-none">
                ...
              </span>
            ) : (
              <Button
                key={item}
                type="button"
                variant="outline"
                size="sm"
                className={
                  item === safePage
                    ? 'h-7 min-w-7 px-2 text-xs font-semibold border-white bg-white text-slate-900 hover:bg-slate-100 hover:text-slate-900'
                    : 'h-7 min-w-7 px-2 text-xs border-slate-600 bg-slate-700/40 text-slate-200 hover:bg-slate-700 hover:text-white'
                }
                onClick={() => onPageChange(item)}
              >
                {item}
              </Button>
            )
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs border-slate-600 bg-slate-700/60 text-slate-100 hover:bg-slate-700 hover:text-white disabled:opacity-40"
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= safeTotalPages}
        >
          Next
          <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs border-slate-600 bg-slate-700/60 text-slate-100 hover:bg-slate-700 hover:text-white disabled:opacity-40"
          onClick={() => onPageChange(safeTotalPages)}
          disabled={safePage >= safeTotalPages}
        >
          Last
          <ChevronsRight className="w-3.5 h-3.5 ml-0.5" />
        </Button>
      </div>
    </div>
  )
}
