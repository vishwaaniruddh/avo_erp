import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Code2, RefreshCw, Wifi, WifiOff } from 'lucide-react'
import { salesOrderM4Api } from '@/api/services'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PaginationControls } from '@/components/ui/pagination'
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { formatCurrency, formatDate } from '@/lib/utils'
import type { SoTallySyncQueueItem } from '@/types'

export function M4TallyOutboxTab() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const [syncFilter, setSyncFilter] = useState<string>('')
  const [xmlModalItem, setXmlModalItem] = useState<SoTallySyncQueueItem | null>(null)
  const [flushNotice, setFlushNotice] = useState<string | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['sales-m4', 'tally-outbox', page, limit, syncFilter],
    queryFn: () => salesOrderM4Api.getTallyOutbox({ page, limit, sync_status: syncFilter }),
  })

  const toggleMutation = useMutation({
    mutationFn: (online: boolean) => salesOrderM4Api.toggleTallyOnline(online),
    onSuccess: (res) => {
      setFlushNotice(
        res.tally_online
          ? 'Tally ERP Prime connector restored ONLINE.'
          : 'Tally ERP Prime connector switched to SIMULATED NETWORK OUTAGE. New SO releases will safely queue XML payloads.'
      )
      queryClient.invalidateQueries({ queryKey: ['sales-m4'] })
    },
  })

  const flushMutation = useMutation({
    mutationFn: () => salesOrderM4Api.flushTallyOutbox(),
    onSuccess: (res) => {
      setFlushNotice(res.message)
      queryClient.invalidateQueries({ queryKey: ['sales-m4'] })
    },
  })

  const tallyOnline = data?.tally_online ?? true
  const stats = data?.stats || { queued_count: 0, retrying_count: 0, synced_count: 0, failed_count: 0 }

  return (
    <div className="space-y-4">
      {/* Tally Connector Outage Simulator & Flush Controls */}
      <Card>
        <CardContent className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {tallyOnline ? (
                <Wifi className="w-5 h-5 text-emerald-600" />
              ) : (
                <WifiOff className="w-5 h-5 text-rose-600" />
              )}
              <h2 className="text-base font-bold text-slate-900">
                Durable Offline Tally Transactional Outbox (SO-11)
              </h2>
              <Badge variant={tallyOnline ? 'success' : 'destructive'}>
                {tallyOnline ? 'TALLY PRIME ONLINE' : 'SIMULATED OUTAGE (OFFLINE)'}
              </Badge>
            </div>
            <p className="text-xs text-slate-500">
              Every SO confirmation writes an atomic Tally Prime XML voucher into the persistent outbox queue with exponential backoff retries.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={tallyOnline ? 'destructive' : 'success'}
              isLoading={toggleMutation.isPending}
              onClick={() => toggleMutation.mutate(!tallyOnline)}
            >
              {tallyOnline ? (
                <>
                  <WifiOff className="w-4 h-4 mr-1.5" />
                  Simulate Tally Outage
                </>
              ) : (
                <>
                  <Wifi className="w-4 h-4 mr-1.5" />
                  Restore Tally Online
                </>
              )}
            </Button>
            <Button
              type="button"
              isLoading={flushMutation.isPending}
              onClick={() => flushMutation.mutate()}
            >
              <RefreshCw className="w-4 h-4 mr-1.5" />
              Force Flush Sync Queue
            </Button>
          </div>
        </CardContent>
      </Card>

      {flushNotice && (
        <div
          role="status"
          className="text-xs rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-900 px-3.5 py-2.5 font-medium"
        >
          {flushNotice}
        </div>
      )}

      {/* Outbox Status Filter Chips */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { value: '', label: 'All Outbox Rows' },
            { value: 'queued', label: `Queued (${stats.queued_count ?? 0})` },
            { value: 'retrying', label: `Retrying (${stats.retrying_count ?? 0})` },
            { value: 'synced', label: `Synced (${stats.synced_count ?? 0})` },
            { value: 'failed', label: `Failed (${stats.failed_count ?? 0})` },
          ].map((f) => (
            <button
              key={f.value || 'all'}
              type="button"
              onClick={() => {
                setSyncFilter(f.value)
                setPage(1)
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border cursor-pointer ${
                syncFilter === f.value
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tally Queue Table */}
      <Card>
        <CardContent className="p-0">
          <Table tableKey="sales_m4_tally_outbox">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-center">#</TableHead>
                <TableHead>Order #</TableHead>
                <TableHead>Customer / Supply Type</TableHead>
                <TableHead>Voucher Type</TableHead>
                <TableHead className="text-right">Voucher Amount</TableHead>
                <TableHead>Sync Status</TableHead>
                <TableHead className="text-center">Retries</TableHead>
                <TableHead>Tally Voucher Ref / Error</TableHead>
                <TableHead>Timestamp</TableHead>
                <TableHead className="text-right">Payload</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-28 text-center text-slate-500">
                    Loading Tally outbox queue...
                  </TableCell>
                </TableRow>
              ) : !data || data.data.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-28 text-center text-slate-500">
                    No voucher sync payloads queued yet.
                  </TableCell>
                </TableRow>
              ) : (
                data.data.map((row, idx) => (
                  <TableRow key={row.id}>
                    <TableCell className="text-center font-mono text-xs text-slate-400">
                      {(data.pagination.page - 1) * data.pagination.limit + idx + 1}
                    </TableCell>
                    <TableCell className="font-mono text-xs font-bold text-blue-600">
                      {row.order_number}
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-medium text-slate-900">{row.customer_name || '-'}</div>
                      <div className="text-[10px] text-slate-500">{row.supply_type || ''}</div>
                    </TableCell>
                    <TableCell className="text-xs font-medium">{row.voucher_type.replace(/_/g, ' ')}</TableCell>
                    <TableCell className="text-right font-semibold text-xs">
                      {formatCurrency(row.grand_total || 0)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          row.sync_status === 'synced'
                            ? 'success'
                            : row.sync_status === 'retrying'
                              ? 'warning'
                              : row.sync_status === 'queued'
                                ? 'info'
                                : 'destructive'
                        }
                      >
                        {row.sync_status.toUpperCase()}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-center font-mono text-xs">{row.retry_count}</TableCell>
                    <TableCell className="text-xs max-w-[220px]">
                      {row.tally_voucher_ref ? (
                        <span className="font-mono font-semibold text-emerald-700">{row.tally_voucher_ref}</span>
                      ) : row.last_error ? (
                        <span className="text-rose-700 text-[11px] line-clamp-2" title={row.last_error}>
                          {row.last_error}
                        </span>
                      ) : (
                        <span className="text-slate-400">Pending flush</span>
                      )}
                    </TableCell>
                    <TableCell className="text-[11px] text-slate-500">
                      {formatDate(row.synced_at || row.created_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" onClick={() => setXmlModalItem(row)}>
                        <Code2 className="w-3.5 h-3.5 mr-1" />
                        Inspect XML
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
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

      {/* XML Payload Preview Modal */}
      <Dialog open={!!xmlModalItem} onClose={() => setXmlModalItem(null)} maxWidth="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Tally Prime XML Payload — {xmlModalItem?.order_number}</DialogTitle>
          <DialogDescription>
            Voucher Type: {xmlModalItem?.voucher_type} | Status: {xmlModalItem?.sync_status.toUpperCase()}
          </DialogDescription>
        </DialogHeader>
        <pre className="bg-slate-900 text-emerald-300 text-[11px] font-mono rounded-lg p-4 overflow-x-auto max-h-96 leading-relaxed">
          {xmlModalItem?.xml_payload}
        </pre>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setXmlModalItem(null)}>
            Close
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  )
}
