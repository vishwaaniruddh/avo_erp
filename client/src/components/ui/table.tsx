import * as React from 'react'
import { Columns3, RotateCcw, Search } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { useTablePreferences } from '@/hooks/useTablePreferences'

export interface TableColumnMeta {
  index: number
  key: string
  label: string
}

interface TableColumnContextValue {
  columns: TableColumnMeta[]
  hiddenIndices: Set<number>
  visibleCount: number
}

const TableColumnContext = React.createContext<TableColumnContextValue>({
  columns: [],
  hiddenIndices: new Set(),
  visibleCount: 0,
})

function extractNodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') {
    return ''
  }
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }
  if (Array.isArray(node)) {
    return node.map(extractNodeText).join(' ')
  }
  if (React.isValidElement(node)) {
    const el = node as React.ReactElement<{ children?: React.ReactNode }>
    return extractNodeText(el.props.children)
  }
  return ''
}

function flattenElements(children: React.ReactNode): React.ReactElement[] {
  const result: React.ReactElement[] = []
  React.Children.forEach(children, (child) => {
    if (child === null || child === undefined || typeof child === 'boolean') {
      return
    }
    if (Array.isArray(child)) {
      result.push(...flattenElements(child))
      return
    }
    if (!React.isValidElement(child)) {
      return
    }
    if (child.type === React.Fragment) {
      const frag = child as React.ReactElement<{ children?: React.ReactNode }>
      result.push(...flattenElements(frag.props.children))
      return
    }
    result.push(child)
  })
  return result
}

function isElementOfComponent(el: React.ReactElement, component: any, name: string): boolean {
  return el.type === component || (el.type as any)?.displayName === name
}

function fnv1aHex(str: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function extractTableColumns(children: React.ReactNode): TableColumnMeta[] {
  const topElements = flattenElements(children)
  const headerEl = topElements.find((el) => isElementOfComponent(el, TableHeader, 'TableHeader'))
  if (!headerEl) {
    return []
  }

  const headerChildren = flattenElements((headerEl.props as { children?: React.ReactNode }).children)
  const headerRow = headerChildren.find((el) => isElementOfComponent(el, TableRow, 'TableRow'))
  if (!headerRow) {
    return []
  }

  const headCells = flattenElements((headerRow.props as { children?: React.ReactNode }).children)
  const usedKeys = new Set<string>()
  const columns: TableColumnMeta[] = []

  headCells.forEach((cell, idx) => {
    const props = cell.props as TableHeadProps & { 'aria-label'?: string }
    const rawText = (props.colLabel || props['aria-label'] || extractNodeText(props.children))
      .replace(/\s+/g, ' ')
      .trim()

    let label = rawText
    let baseKey = ''

    if (props.colKey && props.colKey.trim() !== '') {
      baseKey = props.colKey.trim()
      if (!label) label = baseKey
    } else if (rawText === '#') {
      label = '# (Sr. No.)'
      baseKey = 'row_no'
    } else if (rawText === '') {
      label = `Column ${idx + 1}`
      baseKey = `col_${idx + 1}`
    } else {
      baseKey =
        rawText
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '') || `col_${idx + 1}`
    }

    let uniqueKey = baseKey
    if (usedKeys.has(uniqueKey)) {
      uniqueKey = `${baseKey}_${idx + 1}`
    }
    usedKeys.add(uniqueKey)

    columns.push({
      index: idx,
      key: uniqueKey,
      label,
    })
  })

  return columns
}

interface TableColumnToolbarProps {
  columns: TableColumnMeta[]
  hiddenColumns: string[]
  onChangeHidden: (nextHidden: string[]) => void
  isSaving: boolean
}

function TableColumnToolbar({
  columns,
  hiddenColumns,
  onChangeHidden,
  isSaving,
}: TableColumnToolbarProps) {
  const reactId = React.useId()
  const popoverId = `table-col-popover-${reactId.replace(/:/g, '')}`
  const supportsPopover =
    typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover')

  const [fallbackOpen, setFallbackOpen] = React.useState(false)
  const [colSearch, setColSearch] = React.useState('')
  const wrapperRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    if (supportsPopover || !fallbackOpen) return
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setFallbackOpen(false)
      }
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFallbackOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [supportsPopover, fallbackOpen])

  const hiddenSet = React.useMemo(() => new Set(hiddenColumns), [hiddenColumns])
  const hiddenCount = columns.filter((c) => hiddenSet.has(c.key)).length
  const visibleCount = columns.length - hiddenCount

  const filteredColumns = React.useMemo(() => {
    const q = colSearch.trim().toLowerCase()
    if (!q) return columns
    return columns.filter((c) => c.label.toLowerCase().includes(q) || c.key.toLowerCase().includes(q))
  }, [columns, colSearch])

  const toggleColumn = (colKey: string, checked: boolean) => {
    if (checked) {
      onChangeHidden(hiddenColumns.filter((k) => k !== colKey))
    } else {
      // Never allow hiding the final remaining column
      if (visibleCount <= 1) return
      onChangeHidden([...hiddenColumns, colKey])
    }
  }

  const resetAll = () => {
    onChangeHidden([])
  }

  const panelContent = (
    <>
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-100 bg-slate-50/80">
        <div>
          <div className="text-xs font-semibold text-slate-900">Visible Columns</div>
          <div className="text-[10px] text-slate-500">
            {visibleCount} of {columns.length} shown
          </div>
        </div>
        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={resetAll}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-600 hover:text-blue-700 hover:bg-blue-50 rounded transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            Show All
          </button>
        )}
      </div>

      {columns.length >= 8 && (
        <div className="px-2.5 py-2 border-b border-slate-100">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2 top-2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={colSearch}
              onChange={(e) => setColSearch(e.target.value)}
              placeholder="Filter columns..."
              aria-label="Filter table columns"
              className="w-full h-7 pl-7 pr-2 text-xs border-0 border-b border-zinc-300 bg-transparent focus:outline-none focus:border-zinc-900"
            />
          </div>
        </div>
      )}

      <div className="max-h-64 overflow-y-auto py-1.5 px-1.5 space-y-0.5 custom-scrollbar">
        {filteredColumns.length === 0 ? (
          <div className="py-3 px-2 text-center text-[11px] text-slate-400">No matching columns</div>
        ) : (
          filteredColumns.map((col) => {
            const isVisible = !hiddenSet.has(col.key)
            const isLastVisible = isVisible && visibleCount <= 1
            return (
              <label
                key={col.key}
                className={cn(
                  'flex items-center gap-2 px-2 py-1.5 rounded text-xs cursor-pointer select-none transition-colors',
                  isLastVisible
                    ? 'opacity-60 cursor-not-allowed'
                    : 'hover:bg-slate-100 text-slate-700'
                )}
                title={isLastVisible ? 'At least one column must remain visible' : undefined}
              >
                <input
                  type="checkbox"
                  checked={isVisible}
                  disabled={isLastVisible}
                  onChange={(e) => toggleColumn(col.key, e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-500 accent-slate-900"
                />
                <span className="truncate">{col.label}</span>
              </label>
            )
          })
        )}
      </div>

      <div className="px-3 py-1.5 border-t border-slate-100 bg-slate-50/70 text-[10px] text-slate-500 flex items-center justify-between">
        <span>{isSaving ? 'Saving to database...' : 'Saved automatically'}</span>
        <span>Per-user</span>
      </div>
    </>
  )

  return (
    <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-100/80 border-b border-slate-200">
      <div className="flex items-center gap-2 text-[11px] text-slate-500">
        {hiddenCount > 0 ? (
          <>
            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
              {hiddenCount} {hiddenCount === 1 ? 'column' : 'columns'} hidden
            </span>
            <button
              type="button"
              onClick={resetAll}
              className="text-blue-600 hover:underline font-medium"
            >
              Show all
            </button>
          </>
        ) : (
          <span>All {columns.length} columns visible</span>
        )}
      </div>

      <div ref={wrapperRef} className="relative inline-flex items-center">
        {supportsPopover ? (
          <>
            <button
              type="button"
              popoverTarget={popoverId}
              className={cn(
                'inline-flex items-center gap-1.5 h-7 px-2.5 rounded border text-[11px] font-medium transition-colors cursor-pointer',
                hiddenCount > 0
                  ? 'bg-slate-800 text-white border-slate-800 hover:bg-slate-700'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              )}
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>
                Columns ({visibleCount}/{columns.length})
              </span>
            </button>

            <div
              id={popoverId}
              {...({ popover: 'auto' } as any)}
              className="table-col-popover w-64 rounded-lg border border-slate-200 bg-white text-slate-900 shadow-xl overflow-hidden"
            >
              {panelContent}
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              aria-expanded={fallbackOpen}
              onClick={() => setFallbackOpen((prev) => !prev)}
              className={cn(
                'inline-flex items-center gap-1.5 h-7 px-2.5 rounded border text-[11px] font-medium transition-colors cursor-pointer',
                hiddenCount > 0
                  ? 'bg-slate-800 text-white border-slate-800 hover:bg-slate-700'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              )}
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>
                Columns ({visibleCount}/{columns.length})
              </span>
            </button>

            {fallbackOpen && (
              <div className="absolute right-0 top-full mt-1.5 z-50 w-64 rounded-lg border border-slate-200 bg-white text-slate-900 shadow-xl overflow-hidden">
                {panelContent}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export interface TableProps extends React.HTMLAttributes<HTMLTableElement> {
  tableKey?: string
  hideColumnToggle?: boolean
}

export function Table({
  className,
  children,
  tableKey,
  hideColumnToggle = false,
  ...props
}: TableProps) {
  const { pathname } = useLocation()

  const columns = React.useMemo(() => extractTableColumns(children), [children])

  const resolvedTableKey = React.useMemo(() => {
    if (tableKey && tableKey.trim() !== '') {
      return tableKey.trim().slice(0, 160)
    }
    if (columns.length === 0) {
      return ''
    }
    const cleanPath = (pathname || '/').replace(/\/\d+(?=\/|$)/g, '/:id')
    const rawSig = columns.map((c) => c.key).join('|')
    const hash = fnv1aHex(rawSig)
    const combined = `${cleanPath}::${rawSig.slice(0, 80)}#${hash}`
    return combined.slice(0, 160)
  }, [tableKey, pathname, columns])

  const { hiddenColumns, setHiddenColumns, isSaving } = useTablePreferences(
    hideColumnToggle ? '' : resolvedTableKey
  )

  const ctxValue = React.useMemo<TableColumnContextValue>(() => {
    if (hideColumnToggle || columns.length < 2 || hiddenColumns.length === 0) {
      return {
        columns,
        hiddenIndices: new Set<number>(),
        visibleCount: columns.length,
      }
    }

    const hiddenKeySet = new Set(hiddenColumns)
    const nextHiddenIndices = new Set<number>()
    for (const col of columns) {
      if (hiddenKeySet.has(col.key)) {
        nextHiddenIndices.add(col.index)
      }
    }

    // Guard: never hide every single column
    if (nextHiddenIndices.size >= columns.length) {
      nextHiddenIndices.delete(0)
    }

    return {
      columns,
      hiddenIndices: nextHiddenIndices,
      visibleCount: Math.max(1, columns.length - nextHiddenIndices.size),
    }
  }, [hideColumnToggle, columns, hiddenColumns])

  const showToolbar = !hideColumnToggle && columns.length >= 2 && resolvedTableKey !== ''

  return (
    <TableColumnContext.Provider value={ctxValue}>
      <div className="w-full">
        {showToolbar && (
          <TableColumnToolbar
            columns={columns}
            hiddenColumns={hiddenColumns}
            onChangeHidden={setHiddenColumns}
            isSaving={isSaving}
          />
        )}
        <div className="relative w-full overflow-x-auto">
          <table
            className={cn('w-full caption-bottom text-xs text-left whitespace-nowrap', className)}
            {...props}
          >
            {children}
          </table>
        </div>
      </div>
    </TableColumnContext.Provider>
  )
}
Table.displayName = 'Table'

export function TableHeader({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn('[&_tr]:border-b [&_tr]:border-slate-700 [&_tr]:hover:bg-transparent bg-slate-800', className)} {...props} />
}
TableHeader.displayName = 'TableHeader'

export function TableFooter({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tfoot
      className={cn('border-t border-slate-700 bg-slate-800 font-medium text-slate-100 [&>tr]:last:border-b-0', className)}
      {...props}
    />
  )
}
TableFooter.displayName = 'TableFooter'

export function TableBody({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn('[&_tr:last-child]:border-0', className)} {...props} />
}
TableBody.displayName = 'TableBody'

export function TableRow({ className, children, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  const { columns, hiddenIndices, visibleCount } = React.useContext(TableColumnContext)

  const filteredChildren = React.useMemo(() => {
    if (columns.length === 0 || hiddenIndices.size === 0) {
      return children
    }

    const cells = flattenElements(children)
    if (cells.length === 0) {
      return children
    }

    const renderedCells: React.ReactElement[] = []
    let colCursor = 0

    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i]
      const rawColSpan = Number((cell.props as { colSpan?: number })?.colSpan ?? 1)
      const span = Number.isFinite(rawColSpan) && rawColSpan > 1 ? rawColSpan : 1

      if (span > 1) {
        if (cells.length === 1) {
          renderedCells.push(
            React.cloneElement(cell as React.ReactElement<any>, {
              colSpan: Math.max(1, visibleCount),
            })
          )
        } else {
          let visibleInSpan = 0
          const endIdx = Math.min(columns.length, colCursor + span)
          for (let c = colCursor; c < endIdx; c++) {
            if (!hiddenIndices.has(c)) {
              visibleInSpan++
            }
          }
          if (visibleInSpan > 0) {
            renderedCells.push(
              React.cloneElement(cell as React.ReactElement<any>, {
                colSpan: visibleInSpan,
              })
            )
          }
        }
        colCursor += span
      } else {
        const isHidden = hiddenIndices.has(colCursor)
        colCursor += 1
        if (!isHidden) {
          renderedCells.push(cell)
        }
      }
    }

    return renderedCells
  }, [children, columns.length, hiddenIndices, visibleCount])

  return (
    <tr
      className={cn(
        'border-b border-zinc-100 transition-colors hover:bg-zinc-50/80 data-[state=selected]:bg-zinc-100',
        className
      )}
      {...props}
    >
      {filteredChildren}
    </tr>
  )
}
TableRow.displayName = 'TableRow'

export interface TableHeadProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  colKey?: string
  colLabel?: string
}

export function TableHead({ className, colKey: _colKey, colLabel: _colLabel, ...props }: TableHeadProps) {
  return (
    <th
      className={cn(
        'h-9 px-3 text-left align-middle font-semibold text-slate-100 text-[11px] uppercase tracking-wider [&:has([role=checkbox])]:pr-0 whitespace-nowrap',
        className
      )}
      {...props}
    />
  )
}
TableHead.displayName = 'TableHead'

export function TableCell({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={cn('py-2 px-3 align-middle text-zinc-800 text-xs [&:has([role=checkbox])]:pr-0 whitespace-nowrap', className)}
      {...props}
    />
  )
}
TableCell.displayName = 'TableCell'
