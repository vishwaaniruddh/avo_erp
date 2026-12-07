import { useId, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  AlertTriangle,
  Barcode,
  CheckCircle2,
  FileCheck,
  FileText,
  Keyboard,
  Lock,
  Plus,
  Printer,
  QrCode,
  Search,
  Truck,
} from 'lucide-react'
import { customerApi, inventoryApi, invoiceApi, mastersApi, orderApi } from '@/api/services'
import { trackDownload } from '@/lib/telemetry'
import { useSiteSettingsStore } from '@/store/siteSettingsStore'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PaginationControls } from '@/components/ui/pagination'
import { useClientPagination } from '@/hooks/useClientPagination'
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type {
  CityMaster,
  CourierMaster,
  Customer,
  EquipmentFatCategory,
  Invoice,
  Order,
  StateMaster,
  TrackingMilestone,
  WarehouseDispatch,
  WarehouseHub,
  ZoneMaster,
} from '@/types'

import { Select } from '@/components/ui/searchable-select'
export function InventoryDispatchPage() {
  const queryClient = useQueryClient()
  const baseId = useId()
  const siteSettings = useSiteSettingsStore((s) => s.settings)

  const [statusFilter, setStatusFilter] = useState('ALL')
  const [search, setSearch] = useState('')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Queue / Tally Import modal (zero mock pre-fills, DB-driven selectors)
  const [isNewOpen, setIsNewOpen] = useState(false)
  const [sourceSystem, setSourceSystem] = useState<'ERP_SO' | 'TALLY_API'>('ERP_SO')
  const [whId, setWhId] = useState('')
  const [selectedOrderId, setSelectedOrderId] = useState('')
  const [selectedCustomerId, setSelectedCustomerId] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [orderNumber, setOrderNumber] = useState('')
  const [destCity, setDestCity] = useState('')
  const [destState, setDestState] = useState('')
  const [destStateId, setDestStateId] = useState('')
  const [destZoneId, setDestZoneId] = useState('')
  const [eqCategory, setEqCategory] = useState<EquipmentFatCategory>('IN_HOUSE')
  const [creditHoldDays, setCreditHoldDays] = useState('')

  // WH-08 Serial Scan modal
  const [scanTarget, setScanTarget] = useState<WarehouseDispatch | null>(null)
  const [scanMode, setScanMode] = useState<'SCAN' | 'MOBILE' | 'MANUAL'>('SCAN')
  const [serialInput, setSerialInput] = useState('')

  // WH-06 Courier Dispatch modal
  const [dispatchTarget, setDispatchTarget] = useState<WarehouseDispatch | null>(null)
  const [courierId, setCourierId] = useState('')
  const [docketLr, setDocketLr] = useState('')
  const [vehicleNo, setVehicleNo] = useState('')
  const [dockName, setDockName] = useState('')
  const [weightKg, setWeightKg] = useState('')

  // WH-07 / WH-09 Tracking & POD modal
  const [trackTarget, setTrackTarget] = useState<WarehouseDispatch | null>(null)
  const [milestoneStatus, setMilestoneStatus] = useState('')
  const [milestoneLoc, setMilestoneLoc] = useState('')
  const [podRef, setPodRef] = useState('')
  const [markDelayed, setMarkDelayed] = useState(false)

  // WH-05 Printable Delivery Challan preview
  const [dcPreviewTarget, setDcPreviewTarget] = useState<WarehouseDispatch | null>(null)

  const { data: overview } = useQuery({
    queryKey: ['inventory-overview'],
    queryFn: inventoryApi.getOverview,
  })
  const { data: dispatches = [], isLoading } = useQuery<WarehouseDispatch[]>({
    queryKey: ['inventory-dispatches', statusFilter, search],
    queryFn: () => inventoryApi.getDispatches({ status: statusFilter, search: search || undefined }),
  })
  const dispatchPagination = useClientPagination(dispatches, 20)
  const { data: warehouses = [] } = useQuery<WarehouseHub[]>({
    queryKey: ['inventory-warehouses'],
    queryFn: inventoryApi.getWarehouses,
  })
  const { data: couriers = [] } = useQuery<CourierMaster[]>({
    queryKey: ['masters-couriers'],
    queryFn: () => mastersApi.getCouriers(),
    enabled: Boolean(dispatchTarget),
    staleTime: 300000,
  })
  const { data: zones = [] } = useQuery<ZoneMaster[]>({
    queryKey: ['masters-zones'],
    queryFn: () => mastersApi.getZones(),
    enabled: isNewOpen,
    staleTime: 300000,
  })
  const { data: rawCustomers } = useQuery({
    queryKey: ['customers-all'],
    queryFn: () => customerApi.getAll({ all: true }),
    enabled: isNewOpen,
    staleTime: 60000,
  })
  const customers: Customer[] = useMemo(
    () => (Array.isArray(rawCustomers) ? rawCustomers : (rawCustomers as any)?.data || []),
    [rawCustomers]
  )
  const { data: ordersRes } = useQuery({
    queryKey: ['orders-for-dispatch'],
    queryFn: () => orderApi.getAll({ page: 1, limit: 100 }),
    enabled: isNewOpen,
    staleTime: 60000,
  })
  const orders: Order[] = useMemo(() => ordersRes?.data || [], [ordersRes])

  const { data: invoicesRes } = useQuery({
    queryKey: ['invoices-for-dispatch'],
    queryFn: () => invoiceApi.getAll({ page: 1, limit: 100 }),
    enabled: isNewOpen,
    staleTime: 60000,
  })
  const invoices: Invoice[] = useMemo(() => invoicesRes?.data || [], [invoicesRes])

  const { data: states = [] } = useQuery<StateMaster[]>({
    queryKey: ['masters-states-dispatch'],
    queryFn: () => mastersApi.getStates(),
    enabled: isNewOpen,
    staleTime: 300000,
  })

  const { data: rawCities } = useQuery({
    queryKey: ['masters-cities-by-state', destStateId],
    queryFn: () => mastersApi.getCities({ state_id: Number(destStateId) }),
    enabled: isNewOpen && Boolean(destStateId),
    staleTime: 300000,
  })
  const cities: CityMaster[] = useMemo(
    () => (Array.isArray(rawCities) ? rawCities : (rawCities as any)?.data || []),
    [rawCities]
  )

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['inventory-dispatches'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-overview'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-fat'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-freight'] })
  }

  const showToast = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message })
    if (type === 'success') setTimeout(() => setFeedback(null), 4000)
  }

  const createMutation = useMutation({
    mutationFn: inventoryApi.createDispatch,
    onSuccess: (d) => {
      invalidate()
      setIsNewOpen(false)
      showToast(
        'success',
        d.fat_status === 'Sample_Exempt'
          ? `Dispatch ${d.dispatch_number} queued (10% Third-Party sample exempt — ready to scan).`
          : `Dispatch ${d.dispatch_number} queued and locked pending WH-13 FAT QA clearance.`
      )
    },
    onError: (e: any) => showToast('error', e?.message || 'Failed to queue dispatch.'),
  })

  const scanMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: any }) => inventoryApi.scanSerialAndPack(id, data),
    onSuccess: (d) => {
      invalidate()
      setScanTarget(null)
      showToast(
        'success',
        d.manual_entry_flag
          ? `Serial bound (${d.dc_number}), flagged MANUAL_KEYBOARD_ENTRY for compliance spot-check.`
          : `Barcode verified and Delivery Challan ${d.dc_number} generated.`
      )
    },
    onError: (e: any) => showToast('error', e?.response?.data?.message || e?.message || 'Scan rejected.'),
  })

  const assignMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: any }) => inventoryApi.assignCourierDispatch(id, data),
    onSuccess: (d) => {
      invalidate()
      setDispatchTarget(null)
      showToast('success', `Dispatched via ${d.courier_name} (LR: ${d.docket_lr_number}). Added to Freight Ledger.`)
    },
    onError: (e: any) => showToast('error', e?.response?.data?.message || e?.message || 'Courier handoff failed.'),
  })

  const trackMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: any }) => inventoryApi.updateTrackingOrPod(id, data),
    onSuccess: (d) => {
      invalidate()
      setTrackTarget(null)
      showToast(
        'success',
        d.status === 'Delivered'
          ? `Signed POD verified (${d.pod_file_ref}) — Delivery closed & Installation Gate unlocked.`
          : `Transit milestone recorded for ${d.dispatch_number}.`
      )
    },
    onError: (e: any) => showToast('error', e?.message || 'Failed to update tracking.'),
  })

  const parseEvents = (raw?: string | null): TrackingMilestone[] => {
    try {
      return raw ? JSON.parse(raw) : []
    } catch {
      return []
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-3.5 px-4 rounded-lg border border-zinc-200 shadow-2xs">
        <div>
          <h1 className="text-sm font-semibold tracking-tight text-zinc-900 flex items-center gap-2">
            <Barcode className="w-4 h-4 text-zinc-800" />
            Dispatch Queue, Serial Scan &amp; Carrier Tracking
            <span className="text-[10px] font-mono bg-zinc-100 text-zinc-700 px-1.5 py-0.5 rounded border border-zinc-200">
              WH-05..09 · WH-11..12
            </span>
          </h1>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Net SO aging queue, Tally API invoice stream, barcode/QR serial verification, dock dispatch &amp; signed POD closure.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setWhId('')
            setSelectedOrderId('')
            setSelectedCustomerId('')
            setDestZoneId('')
            setDestStateId('')
            setDestCity('')
            setDestState('')
            setCustomerName('')
            setInvoiceNumber('')
            setOrderNumber('')
            setCreditHoldDays('')
            setIsNewOpen(true)
          }}
          className="h-8 text-xs bg-zinc-900 hover:bg-black text-white shrink-0"
        >
          <Plus className="w-3.5 h-3.5 mr-1.5" />
          Queue SO / Import Tally Invoice
        </Button>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
          className={`flex items-center justify-between px-3 py-2 rounded-md border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="font-bold px-1 cursor-pointer">×</button>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">WH-13 FAT Blocks</p>
              <p className="text-lg font-bold text-rose-700 font-mono mt-0.5">{overview?.fat_pending_blocks ?? 0}</p>
              <p className="text-[10px] text-zinc-500">Blocked pending QA cert</p>
            </div>
            <div className="w-8 h-8 rounded-md bg-rose-50 text-rose-700 flex items-center justify-center">
              <Lock className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">In Transit</p>
              <p className="text-lg font-bold text-blue-700 font-mono mt-0.5">{overview?.in_transit_dispatches ?? 0}</p>
              <p className="text-[10px] text-zinc-500">{overview?.delayed_sla_alerts ?? 0} delayed SLA alerts</p>
            </div>
            <div className="w-8 h-8 rounded-md bg-blue-50 text-blue-700 flex items-center justify-center">
              <Truck className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Manual Serial Alerts</p>
              <p className="text-lg font-bold text-amber-700 font-mono mt-0.5">{overview?.manual_scan_alerts ?? 0}</p>
              <p className="text-[10px] text-zinc-500">WH-08 keyboard overrides</p>
            </div>
            <div className="w-8 h-8 rounded-md bg-amber-50 text-amber-700 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Delivered / Closed</p>
              <p className="text-lg font-bold text-emerald-700 font-mono mt-0.5">
                {dispatches.filter((d) => d.status === 'Delivered').length}
              </p>
              <p className="text-[10px] text-zinc-500">Signed POD verified</p>
            </div>
            <div className="w-8 h-8 rounded-md bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <FileCheck className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card className="border-zinc-200 shadow-2xs">
        <CardContent className="p-3 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-zinc-400" />
            <Input
              type="search"
              aria-label="Search dispatch queue"
              placeholder="Search Dispatch #, Invoice #, LR Docket, Serial #, or Customer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-xs bg-zinc-50/60"
            />
          </div>
          <Select
            aria-label="Filter by dispatch status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 px-2.5 text-xs rounded-md border border-zinc-200 bg-zinc-50"
          >
            <option value="ALL">All Stages</option>
            <option value="Ready_For_FAT">Ready_For_FAT (Blocked)</option>
            <option value="FAT_Cleared">FAT_Cleared (Scan Ready)</option>
            <option value="Packed_DC_Ready">Packed_DC_Ready</option>
            <option value="In_Transit">In_Transit</option>
            <option value="Delayed_Alert">Delayed_Alert</option>
            <option value="Delivered">Delivered</option>
          </Select>
        </CardContent>
      </Card>

      {/* Queue Table sorted by Net SO Aging */}
      <Card className="border-zinc-200 shadow-2xs">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-center text-[11px]">#</TableHead>
                <TableHead className="text-[11px]">Dispatch / Invoice / Net Aging</TableHead>
                <TableHead className="text-[11px]">Consignee &amp; Destination</TableHead>
                <TableHead className="text-[11px]">WH-13 FAT Gate</TableHead>
                <TableHead className="text-[11px]">Serial &amp; Scan Audit</TableHead>
                <TableHead className="text-[11px]">Carrier / LR / POD</TableHead>
                <TableHead className="text-[11px]">Stage</TableHead>
                <TableHead className="text-[11px] text-right">Workflow Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8 text-xs text-zinc-500">
                    Loading Net SO Aging Dispatch Queue...
                  </TableCell>
                </TableRow>
              ) : dispatches.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8 text-xs text-zinc-500">
                    No dispatch items found.
                  </TableCell>
                </TableRow>
              ) : (
                dispatchPagination.paginatedItems.map((d, idx) => {
                  const fatOk = d.fat_status === 'Cleared' || d.fat_status === 'Sample_Exempt'
                  return (
                    <TableRow key={d.id}>
                      <TableCell className="text-center font-mono text-[11px] text-zinc-400 w-10">
                        {dispatchPagination.offset + idx + 1}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-mono font-semibold text-zinc-900">{d.dispatch_number}</div>
                        <div className="text-[10px] text-zinc-500 font-mono">
                          {d.invoice_number || d.order_number || '—'} · {d.source_system}
                        </div>
                        <div className="text-[10px] font-medium text-blue-700 mt-0.5">
                          Net Aging: {d.net_so_aging_days}d (Hold: {d.credit_hold_days}d)
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium text-zinc-900">{d.customer_name}</div>
                        <div className="text-[10px] text-zinc-500">
                          {[d.destination_city, d.destination_state, d.destination_zone_name].filter(Boolean).join(' · ') || d.warehouse_name}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium ${
                            fatOk
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {!fatOk && <Lock className="w-2.5 h-2.5" />}
                          {d.fat_status}
                        </span>
                        <div className="text-[10px] font-mono text-zinc-500 mt-0.5">
                          {d.equipment_category} {d.fat_certificate_ref ? `· ${d.fat_certificate_ref}` : ''}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {d.serial_number ? (
                          <>
                            <div className="font-mono text-[11px] font-medium text-zinc-900">{d.serial_number}</div>
                            <div className="flex items-center gap-1 mt-0.5">
                              {d.manual_entry_flag ? (
                                <span className="text-[9px] px-1 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200 font-mono">
                                  MANUAL_ENTRY
                                </span>
                              ) : (
                                <span className="text-[9px] px-1 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono">
                                  {d.scan_mode}_VERIFIED
                                </span>
                              )}
                            </div>
                          </>
                        ) : (
                          <span className="text-[11px] text-zinc-400">Not Scanned</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        {d.docket_lr_number ? (
                          <>
                            <div className="font-medium text-zinc-900">{d.courier_name}</div>
                            <div className="text-[10px] font-mono text-zinc-600">LR: {d.docket_lr_number}</div>
                            {d.pod_file_ref && (
                              <div className="text-[10px] text-emerald-700 truncate max-w-[140px]">POD: {d.pod_file_ref}</div>
                            )}
                          </>
                        ) : (
                          <span className="text-[11px] text-zinc-400">Awaiting Dispatch</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex px-1.5 py-0.5 rounded bg-zinc-100 border border-zinc-200 text-[10px] font-mono">
                          {d.status}
                        </span>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          {!d.serial_number && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setScanTarget(d)
                                setScanMode('SCAN')
                                setSerialInput('')
                              }}
                              className="h-7 px-2 text-[11px]"
                            >
                              <QrCode className="w-3 h-3 mr-1" /> Scan Serial
                            </Button>
                          )}
                          {d.dc_number && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setDcPreviewTarget(d)}
                              title="Print Barcoded Delivery Challan"
                              className="h-7 px-2 text-[11px]"
                            >
                              <Printer className="w-3 h-3 mr-1" /> DC
                            </Button>
                          )}
                          {d.serial_number && !d.docket_lr_number && (
                            <Button
                              size="sm"
                              onClick={() => {
                                setDispatchTarget(d)
                                setCourierId('')
                                setDocketLr('')
                                setVehicleNo('')
                                setDockName('')
                                setWeightKg('')
                              }}
                              className="h-7 px-2 text-[11px] bg-zinc-900 hover:bg-black text-white"
                            >
                              <Truck className="w-3 h-3 mr-1" /> Dispatch LR
                            </Button>
                          )}
                          {d.docket_lr_number && d.status !== 'Delivered' && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setTrackTarget(d)
                                setMilestoneStatus('')
                                setMilestoneLoc(d.destination_city || '')
                                setPodRef('')
                                setMarkDelayed(false)
                              }}
                              className="h-7 px-2 text-[11px] border-blue-300 text-blue-700"
                            >
                              <FileText className="w-3 h-3 mr-1" /> Track / POD
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
        {dispatchPagination.totalItems > 0 && (
          <PaginationControls
            currentPage={dispatchPagination.currentPage}
            totalPages={dispatchPagination.totalPages}
            totalItems={dispatchPagination.totalItems}
            limit={dispatchPagination.limit}
            onPageChange={dispatchPagination.setPage}
            onLimitChange={dispatchPagination.setLimit}
          />
        )}
      </Card>

      {/* Modal: Queue SO / Tally Invoice Import (WH-11) */}
      <Dialog open={isNewOpen} onClose={() => setIsNewOpen(false)} maxWidth="max-w-lg" ariaLabel="Queue dispatch from SO or Tally">
        <DialogHeader>
          <DialogTitle>Queue Sales Order / Tally Invoice (WH-11)</DialogTitle>
          <DialogDescription>Automatically creates WH-13 FAT QA entry (10% sampling for 3rd-party bought-out).</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            createMutation.mutate({
              source_system: sourceSystem,
              warehouse_id: Number(whId),
              order_id: selectedOrderId ? Number(selectedOrderId) : undefined,
              customer_id: selectedCustomerId ? Number(selectedCustomerId) : undefined,
              customer_name: customerName,
              invoice_number: invoiceNumber || undefined,
              order_number: orderNumber || undefined,
              destination_city: destCity || undefined,
              destination_state: destState || undefined,
              destination_zone_id: destZoneId ? Number(destZoneId) : undefined,
              equipment_category: eqCategory,
              credit_hold_days: creditHoldDays !== '' ? parseInt(creditHoldDays, 10) || 0 : 0,
            })
          }}
          className="space-y-3 py-2"
        >
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-src`} className="text-xs">Source Stream</Label>
              <Select id={`${baseId}-src`} value={sourceSystem} onChange={(e) => setSourceSystem(e.target.value as any)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1">
                <option value="ERP_SO">ERP Confirmed Sales Order</option>
                <option value="TALLY_API">TALLY_API Invoice Stream (WH-11)</option>
              </Select>
            </div>
            <div>
              <Label htmlFor={`${baseId}-wh`} className="text-xs">Dispatch Warehouse *</Label>
              <Select id={`${baseId}-wh`} value={whId} onChange={(e) => setWhId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
                <option value="">-- Select Warehouse --</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </Select>
            </div>
          </div>
          {orders.length > 0 && (
            <div>
              <Label htmlFor={`${baseId}-ordpick`} className="text-xs">Link Database Sales Order (Optional Autofill)</Label>
              <Select
                id={`${baseId}-ordpick`}
                value={selectedOrderId}
                onChange={(e) => {
                  const oid = e.target.value
                  setSelectedOrderId(oid)
                  const o = orders.find((x) => String(x.id) === oid)
                  if (o) {
                    setOrderNumber(o.order_number)
                    setSelectedCustomerId(String(o.customer_id))
                    setCustomerName(o.customer_name)
                    const inv = invoices.find((iv) => Number(iv.order_id) === Number(o.id))
                    if (inv) setInvoiceNumber(inv.invoice_number)
                  }
                }}
                className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1 bg-zinc-50"
              >
                <option value="">-- Select Existing ERP Order --</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.order_number} — {o.customer_name} ({o.status})
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-custpick`} className="text-xs">Customer from Masters DB</Label>
              <Select
                id={`${baseId}-custpick`}
                value={selectedCustomerId}
                onChange={(e) => {
                  const cid = e.target.value
                  setSelectedCustomerId(cid)
                  const c = customers.find((x) => String(x.id) === cid)
                  if (c) {
                    setCustomerName(c.company || c.name)
                  }
                }}
                className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1"
              >
                <option value="">-- Select Customer or Enter Manually --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.company || c.name}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor={`${baseId}-cat`} className="text-xs">Equipment FAT Category</Label>
              <Select id={`${baseId}-cat`} value={eqCategory} onChange={(e) => setEqCategory(e.target.value as EquipmentFatCategory)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1">
                <option value="IN_HOUSE">IN_HOUSE UPS (100% FAT)</option>
                <option value="BATTERY">BATTERY Bank (100% FAT)</option>
                <option value="THIRD_PARTY">THIRD_PARTY (10% Sample)</option>
                <option value="SPARES">SPARES (Standard Check)</option>
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor={`${baseId}-cust`} className="text-xs">Customer / Consignee Name *</Label>
            <Input id={`${baseId}-cust`} value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Select above or enter consignee name" required className="h-8 text-xs mt-1" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-inv`} className="text-xs">Invoice #</Label>
              <Input id={`${baseId}-inv`} list={`${baseId}-inv-list`} value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="Enter or choose invoice #" className="h-8 text-xs font-mono mt-1" />
              <datalist id={`${baseId}-inv-list`}>
                {invoices.map((iv) => <option key={iv.id} value={iv.invoice_number} />)}
              </datalist>
            </div>
            <div>
              <Label htmlFor={`${baseId}-so`} className="text-xs">Sales Order #</Label>
              <Input id={`${baseId}-so`} value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} placeholder="Enter SO number" className="h-8 text-xs font-mono mt-1" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <div>
              <Label htmlFor={`${baseId}-state`} className="text-xs">Destination State</Label>
              <Select
                id={`${baseId}-state`}
                value={destStateId}
                onChange={(e) => {
                  const sid = e.target.value
                  const st = states.find((s) => String(s.id) === sid)
                  setDestStateId(sid)
                  setDestState(st?.name || '')
                  setDestCity('')
                  if (st?.zone_id) setDestZoneId(String(st.zone_id))
                }}
                options={[
                  { value: '', label: '-- Select State --' },
                  ...states.map((s) => ({ value: String(s.id), label: s.name })),
                ]}
              />
            </div>
            <div>
              <Label htmlFor={`${baseId}-city`} className="text-xs">Destination City</Label>
              <Select
                id={`${baseId}-city`}
                value={destCity}
                disabled={!destStateId}
                onChange={(e) => {
                  const cname = e.target.value
                  setDestCity(cname)
                  const match = cities.find((c) => c.name === cname)
                  if (match?.zone_id) setDestZoneId(String(match.zone_id))
                }}
                options={[
                  { value: '', label: destStateId ? '-- Select City --' : '-- Select State First --' },
                  ...cities.map((c) => ({ value: c.name, label: c.name })),
                ]}
              />
            </div>
            <div>
              <Label htmlFor={`${baseId}-zone`} className="text-xs">Destination Zone</Label>
              <Select id={`${baseId}-zone`} value={destZoneId} onChange={(e) => setDestZoneId(e.target.value)}>
                <option value="">-- Select Zone --</option>
                {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor={`${baseId}-hold`} className="text-xs">Credit Hold Days</Label>
              <Input id={`${baseId}-hold`} type="number" min="0" value={creditHoldDays} onChange={(e) => setCreditHoldDays(e.target.value)} placeholder="0" className="h-8 text-xs" />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsNewOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={createMutation.isPending}>Queue for FAT &amp; Dispatch</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Modal: WH-08 Serial Scan Station */}
      <Dialog open={Boolean(scanTarget)} onClose={() => setScanTarget(null)} maxWidth="max-w-md" ariaLabel="WH-08 Serial Scan">
        <DialogHeader>
          <DialogTitle>Dock Serial Scan — {scanTarget?.dispatch_number}</DialogTitle>
          <DialogDescription>Enforces WH-13 FAT clearance before generating barcoded Delivery Challan.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!scanTarget) return
            scanMutation.mutate({ id: scanTarget.id, data: { serial_number: serialInput, scan_mode: scanMode } })
          }}
          className="space-y-3 py-2"
        >
          {scanTarget && !['Cleared', 'Sample_Exempt'].includes(scanTarget.fat_status) && (
            <div className="p-2.5 rounded-md bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>WH-13 Block Active:</strong> FAT status is <strong>{scanTarget.fat_status}</strong>. Submitting will be rejected until QA clears FAT on Stock Bins &amp; FAT Gate.
              </span>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'SCAN', label: 'Laser QR Scan', icon: QrCode },
              { id: 'MOBILE', label: 'Mobile Optical', icon: Barcode },
              { id: 'MANUAL', label: 'Manual Entry', icon: Keyboard },
            ].map((m) => {
              const Icon = m.icon
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setScanMode(m.id as any)}
                  className={`p-2 rounded border text-[11px] font-medium flex flex-col items-center gap-1 cursor-pointer ${
                    scanMode === m.id ? 'bg-zinc-900 text-white border-zinc-900' : 'bg-zinc-50 text-zinc-700 border-zinc-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{m.label}</span>
                </button>
              )
            })}
          </div>

          {scanMode === 'MANUAL' && (
            <div className="p-2 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
              <strong>WH-08 Audit Exception:</strong> Manual keyboard entry flags <code>MANUAL_KEYBOARD_ENTRY</code> on the Audit Dashboard for supervisor spot-check.
            </div>
          )}

          <div>
            <Label htmlFor={`${baseId}-ser`} className="text-xs">Unit Serial Number *</Label>
            <Input
              id={`${baseId}-ser`}
              value={serialInput}
              onChange={(e) => setSerialInput(e.target.value)}
              placeholder="Scan or type unit serial number"
              className="h-8 text-xs font-mono mt-1"
              required
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setScanTarget(null)}>Cancel</Button>
            <Button type="submit" disabled={scanMutation.isPending}>Bind Serial &amp; Generate DC</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Modal: WH-06 Courier Dock Handoff */}
      <Dialog open={Boolean(dispatchTarget)} onClose={() => setDispatchTarget(null)} maxWidth="max-w-md" ariaLabel="Assign courier and LR">
        <DialogHeader>
          <DialogTitle>Dock Handoff &amp; LR Docket ({dispatchTarget?.dc_number})</DialogTitle>
          <DialogDescription>Automatically creates Freight Ledger LR baseline entry (FR-01).</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!dispatchTarget) return
            assignMutation.mutate({
              id: dispatchTarget.id,
              data: {
                courier_id: courierId ? Number(courierId) : undefined,
                docket_lr_number: docketLr,
                vehicle_number: vehicleNo || undefined,
                staging_dock: dockName || undefined,
                weight_kg: parseFloat(weightKg) || 0,
              },
            })
          }}
          className="space-y-3 py-2"
        >
          <div>
            <Label htmlFor={`${baseId}-cour`} className="text-xs">Courier / Transporter *</Label>
            <Select id={`${baseId}-cour`} value={courierId} onChange={(e) => setCourierId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
              <option value="">-- Select Courier Partner --</option>
              {couriers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-lr`} className="text-xs">LR / AWB Docket # *</Label>
              <Input id={`${baseId}-lr`} value={docketLr} onChange={(e) => setDocketLr(e.target.value.toUpperCase())} placeholder="Enter LR / AWB number" className="h-8 text-xs font-mono mt-1" required />
            </div>
            <div>
              <Label htmlFor={`${baseId}-wt`} className="text-xs">Chargeable Wt (Kg) *</Label>
              <Input id={`${baseId}-wt`} type="number" min="1" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} placeholder="Enter weight in kg" className="h-8 text-xs mt-1" required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-veh`} className="text-xs">Vehicle #</Label>
              <Input id={`${baseId}-veh`} value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} placeholder="Optional vehicle registration" className="h-8 text-xs font-mono mt-1" />
            </div>
            <div>
              <Label htmlFor={`${baseId}-dock`} className="text-xs">Staging Dock</Label>
              <Input id={`${baseId}-dock`} value={dockName} onChange={(e) => setDockName(e.target.value)} placeholder="Optional dock / bay code" className="h-8 text-xs font-mono mt-1" />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDispatchTarget(null)}>Cancel</Button>
            <Button type="submit" disabled={assignMutation.isPending}>Confirm Dispatch</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Modal: WH-07 Tracking & WH-09 Signed POD Gate */}
      <Dialog open={Boolean(trackTarget)} onClose={() => setTrackTarget(null)} maxWidth="max-w-md" ariaLabel="Transit tracking and POD">
        <DialogHeader>
          <DialogTitle>Carrier Tracking &amp; Signed POD ({trackTarget?.docket_lr_number})</DialogTitle>
          <DialogDescription>Uploading signed customer POD unlocks Gate 1 closure (WH-09).</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-1 max-h-40 overflow-y-auto border-y border-zinc-100 text-xs">
          {parseEvents(trackTarget?.tracking_events_json).map((ev, i) => (
            <div key={i} className="flex justify-between gap-2 py-1">
              <div>
                <div className="font-semibold text-zinc-800">{ev.status}</div>
                <div className="text-[10px] text-zinc-500">{ev.location} {ev.note ? `· ${ev.note}` : ''}</div>
              </div>
              <span className="text-[10px] font-mono text-zinc-400 shrink-0">{ev.ts}</span>
            </div>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!trackTarget) return
            trackMutation.mutate({
              id: trackTarget.id,
              data: {
                milestone_status: milestoneStatus || undefined,
                location: milestoneLoc || undefined,
                pod_file_ref: podRef || undefined,
                is_delayed: markDelayed,
              },
            })
          }}
          className="space-y-3 py-2"
        >
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-mstat`} className="text-xs">New Milestone Event</Label>
              <Input id={`${baseId}-mstat`} value={milestoneStatus} onChange={(e) => setMilestoneStatus(e.target.value)} placeholder="Enter transit checkpoint status" className="h-8 text-xs mt-1" />
            </div>
            <div>
              <Label htmlFor={`${baseId}-mloc`} className="text-xs">Location / Hub</Label>
              <Input id={`${baseId}-mloc`} value={milestoneLoc} onChange={(e) => setMilestoneLoc(e.target.value)} placeholder="City or transit hub" className="h-8 text-xs mt-1" />
            </div>
          </div>
          <div>
            <Label htmlFor={`${baseId}-pod`} className="text-xs">Customer-Signed POD File Ref (WH-09 Final Closure)</Label>
            <Input id={`${baseId}-pod`} value={podRef} onChange={(e) => setPodRef(e.target.value)} placeholder="Enter signed POD filename or URL" className="h-8 text-xs mt-1" />
          </div>
          <label htmlFor={`${baseId}-delay`} className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
            <input id={`${baseId}-delay`} type="checkbox" checked={markDelayed} onChange={(e) => setMarkDelayed(e.target.checked)} className="accent-zinc-900" />
            Flag SLA Delay (&gt; 48h past ETA)
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setTrackTarget(null)}>Close</Button>
            <Button type="submit" disabled={trackMutation.isPending}>
              {podRef.trim() ? 'Upload POD & Mark Delivered' : 'Update Transit Log'}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Modal: WH-05 Printable Delivery Challan Preview */}
      <Dialog open={Boolean(dcPreviewTarget)} onClose={() => setDcPreviewTarget(null)} maxWidth="max-w-lg" ariaLabel="Delivery Challan">
        <DialogHeader>
          <DialogTitle>Barcoded Delivery Challan — {dcPreviewTarget?.dc_number}</DialogTitle>
          <DialogDescription>WH-05 Printable Dispatch Document with WH-13 &amp; WH-08 verification stamps.</DialogDescription>
        </DialogHeader>
        {dcPreviewTarget && (
          <div className="border border-zinc-300 rounded-md p-4 bg-white space-y-2 text-xs">
            <div className="flex justify-between border-b pb-2">
              <div>
                <div className="font-bold text-sm">{siteSettings.company_name || siteSettings.site_title || 'AVO ERP'}</div>
                <div className="text-[11px] text-zinc-500">Origin Hub: {dcPreviewTarget.warehouse_name} ({dcPreviewTarget.warehouse_code})</div>
                {siteSettings.tax_id_value && (
                  <div className="text-[10px] font-mono text-zinc-400">
                    {siteSettings.tax_id_label || 'Tax ID'}: {siteSettings.tax_id_value}
                  </div>
                )}
              </div>
              <div className="text-right font-mono">
                <div className="font-bold">{dcPreviewTarget.dc_number}</div>
                <div className="text-[10px]">LR: {dcPreviewTarget.docket_lr_number || 'Pending Dock Assign'}</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 py-1">
              <div><strong>Consignee:</strong> {dcPreviewTarget.customer_name}</div>
              <div><strong>Invoice / SO:</strong> {dcPreviewTarget.invoice_number || dcPreviewTarget.order_number || '—'}</div>
              <div><strong>Verified Serial:</strong> <span className="font-mono">{dcPreviewTarget.serial_number}</span></div>
              <div><strong>FAT Cert:</strong> <span className="font-mono">{dcPreviewTarget.fat_certificate_ref || dcPreviewTarget.fat_status}</span></div>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setDcPreviewTarget(null)}>Close</Button>
          <Button
            type="button"
            onClick={() => {
              trackDownload({
                source_screen: '/inventory/dispatch',
                download_type: 'CHALLAN_PRINT',
                reference_code: dcPreviewTarget?.dispatch_number || 'DC',
                filename: `${dcPreviewTarget?.dc_number || dcPreviewTarget?.dispatch_number || 'challan'}.pdf`,
                file_format: 'PDF_PRINT',
                row_or_byte_count: 1,
              })
              window.print()
            }}
          >
            <Printer className="w-3.5 h-3.5 mr-1.5" /> Print Challan PDF
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  )
}
