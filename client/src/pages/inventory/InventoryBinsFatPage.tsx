import { useId, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  AlertTriangle,
  Boxes,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Microscope,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  Warehouse,
  Wrench,
} from 'lucide-react'
import { identityApi, inventoryApi, mastersApi, productApi } from '@/api/services'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PaginationControls } from '@/components/ui/pagination'
import { useClientPagination } from '@/hooks/useClientPagination'
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAuthStore } from '@/store/authStore'
import type {
  CityMaster,
  EngineerSparesCustody,
  InventoryBinStock,
  InventoryStockRequest,
  Product,
  StateMaster,
  StockBinType,
  User,
  WarehouseFatInspection,
  WarehouseHub,
  ZoneMaster,
} from '@/types'

import { Select } from '@/components/ui/searchable-select'
const BIN_META: Record<StockBinType, { label: string; tone: string }> = {
  GOOD_STOCK: { label: 'GOOD_STOCK', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  NEED_TO_REPAIR: { label: 'NEED_TO_REPAIR', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  SCRAP_STOCK: { label: 'SCRAP_STOCK', tone: 'bg-rose-50 text-rose-800 border-rose-200' },
  STANDBY_BUFFER: { label: 'STANDBY_BUFFER', tone: 'bg-blue-50 text-blue-800 border-blue-200' },
}

export function InventoryBinsFatPage() {
  const queryClient = useQueryClient()
  const baseId = useId()
  const { canApproveOrders } = useAuthStore()
  const canApprove = canApproveOrders()

  const [activeSubTab, setActiveSubTab] = useState<'bins' | 'fat' | 'custody' | 'requests'>('bins')
  const [whFilter, setWhFilter] = useState<string>('ALL')
  const [binFilter, setBinFilter] = useState<string>('ALL')
  const [search, setSearch] = useState('')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Adjust / GRN modal (zero pre-filled mock data)
  const [isAdjustOpen, setIsAdjustOpen] = useState(false)
  const [adjWhId, setAdjWhId] = useState('')
  const [adjProductId, setAdjProductId] = useState('')
  const [adjBin, setAdjBin] = useState<StockBinType>('GOOD_STOCK')
  const [adjDelta, setAdjDelta] = useState('')
  const [adjRemarks, setAdjRemarks] = useState('')

  // Add Warehouse Hub modal (DB-driven geo hierarchy)
  const [isWhOpen, setIsWhOpen] = useState(false)
  const [whCode, setWhCode] = useState('')
  const [whName, setWhName] = useState('')
  const [whType, setWhType] = useState<'Factory_Hub' | 'Regional_Hub' | 'Branch_Store'>('Regional_Hub')
  const [whZoneId, setWhZoneId] = useState('')
  const [whStateId, setWhStateId] = useState('')
  const [whCityId, setWhCityId] = useState('')
  const [whPincode, setWhPincode] = useState('')
  const [whAddress, setWhAddress] = useState('')

  // Discrepancy / Transfer Request modal
  const [isReqOpen, setIsReqOpen] = useState(false)
  const [reqWhId, setReqWhId] = useState('')
  const [reqProdId, setReqProdId] = useState('')
  const [reqType, setReqType] = useState('BIN_TRANSFER')
  const [reqFromBin, setReqFromBin] = useState<StockBinType>('NEED_TO_REPAIR')
  const [reqToBin, setReqToBin] = useState<StockBinType>('GOOD_STOCK')
  const [reqQty, setReqQty] = useState('')
  const [reqReason, setReqReason] = useState('')

  // Engineer Spares Issue modal
  const [isIssueOpen, setIsIssueOpen] = useState(false)
  const [issWhId, setIssWhId] = useState('')
  const [issProdId, setIssProdId] = useState('')
  const [issEngId, setIssEngId] = useState('')
  const [issQty, setIssQty] = useState('')
  const [issTicket, setIssTicket] = useState('')
  const [issNotes, setIssNotes] = useState('')

  // Settle Custody modal
  const [settlingItem, setSettlingItem] = useState<EngineerSparesCustody | null>(null)
  const [settleConsume, setSettleConsume] = useState('')
  const [settleGood, setSettleGood] = useState('')
  const [settleRepair, setSettleRepair] = useState('')

  // FAT Decision modal
  const [selectedFat, setSelectedFat] = useState<WarehouseFatInspection | null>(null)
  const [fatDecision, setFatDecision] = useState<'PASS' | 'FAIL'>('PASS')
  const [fatSerial, setFatSerial] = useState('')
  const [fatCert, setFatCert] = useState('')
  const [fatThd, setFatThd] = useState('')
  const [fatVoltage, setFatVoltage] = useState('')
  const [fatNotes, setFatNotes] = useState('')

  const { data: overview } = useQuery({
    queryKey: ['inventory-overview'],
    queryFn: inventoryApi.getOverview,
  })

  const { data: warehouses = [] } = useQuery<WarehouseHub[]>({
    queryKey: ['inventory-warehouses'],
    queryFn: inventoryApi.getWarehouses,
  })

  const { data: bins = [], isLoading: loadingBins } = useQuery<InventoryBinStock[]>({
    queryKey: ['inventory-bins', whFilter, binFilter, search],
    queryFn: () => inventoryApi.getBins({ warehouse_id: whFilter, bin_type: binFilter, search: search || undefined }),
  })

  const { data: requests = [] } = useQuery<InventoryStockRequest[]>({
    queryKey: ['inventory-requests'],
    queryFn: () => inventoryApi.getRequests(),
  })

  const { data: custody = [] } = useQuery<EngineerSparesCustody[]>({
    queryKey: ['inventory-custody'],
    queryFn: () => inventoryApi.getSparesCustody(),
  })

  const { data: fatRows = [] } = useQuery<WarehouseFatInspection[]>({
    queryKey: ['inventory-fat'],
    queryFn: () => inventoryApi.getFatInspections(),
  })

  const binsPagination = useClientPagination(bins, 20)
  const fatPagination = useClientPagination(fatRows, 20)
  const custodyPagination = useClientPagination(custody, 20)
  const requestsPagination = useClientPagination(requests, 20)

  const { data: rawProducts } = useQuery({
    queryKey: ['products-all'],
    queryFn: () => productApi.getAll({ all: true }),
  })
  const products: Product[] = useMemo(
    () => (Array.isArray(rawProducts) ? rawProducts : (rawProducts as any)?.data || []),
    [rawProducts]
  )

  const { data: users = [] } = useQuery<User[]>({
    queryKey: ['identity-users'],
    queryFn: identityApi.getUsers,
    enabled: isIssueOpen,
    staleTime: 60000,
  })

  const { data: zones = [] } = useQuery<ZoneMaster[]>({
    queryKey: ['masters-zones'],
    queryFn: () => mastersApi.getZones(),
    enabled: isWhOpen,
    staleTime: 300000,
  })

  const { data: rawStates } = useQuery({
    queryKey: ['masters-states-all'],
    queryFn: () => mastersApi.getStates(),
    enabled: isWhOpen,
    staleTime: 300000,
  })
  const states: StateMaster[] = useMemo(
    () => (Array.isArray(rawStates) ? rawStates : (rawStates as any)?.data || []),
    [rawStates]
  )

  const { data: rawCities } = useQuery({
    queryKey: ['masters-cities-all', whStateId],
    queryFn: () => mastersApi.getCities({ state_id: Number(whStateId) }),
    enabled: isWhOpen && Boolean(whStateId),
    staleTime: 300000,
  })
  const cities: CityMaster[] = useMemo(
    () => (Array.isArray(rawCities) ? rawCities : (rawCities as any)?.data || []),
    [rawCities]
  )

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['inventory-overview'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-warehouses'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-bins'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-requests'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-custody'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-fat'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-dispatches'] })
    queryClient.invalidateQueries({ queryKey: ['products'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-audit-ledger'] })
    queryClient.invalidateQueries({ queryKey: ['inventory-audit-reconciliation'] })
    queryClient.invalidateQueries({ queryKey: ['product-audit-timeline'] })
  }

  const showToast = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message })
    if (type === 'success') setTimeout(() => setFeedback(null), 4000)
  }

  const adjustMutation = useMutation({
    mutationFn: inventoryApi.adjustBin,
    onSuccess: () => {
      invalidateAll()
      setIsAdjustOpen(false)
      showToast('success', 'Warehouse bin stock updated and synced.')
    },
    onError: (e: any) => showToast('error', e?.message || 'Stock adjustment failed.'),
  })

  const whMutation = useMutation({
    mutationFn: inventoryApi.createWarehouse,
    onSuccess: (w) => {
      invalidateAll()
      setIsWhOpen(false)
      showToast('success', `Warehouse hub ${w.name} (${w.code}) registered in database.`)
    },
    onError: (e: any) => showToast('error', e?.message || 'Failed to register warehouse hub.'),
  })

  const reqMutation = useMutation({
    mutationFn: inventoryApi.createRequest,
    onSuccess: () => {
      invalidateAll()
      setIsReqOpen(false)
      showToast('success', 'Discrepancy / transfer request logged.')
    },
    onError: (e: any) => showToast('error', e?.message || 'Failed to submit request.'),
  })

  const decideReqMutation = useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: 'APPROVE' | 'REJECT' }) =>
      inventoryApi.decideRequest(id, decision),
    onSuccess: () => {
      invalidateAll()
      showToast('success', 'Stock request processed.')
    },
    onError: (e: any) => showToast('error', e?.message || 'Failed to process request.'),
  })

  const issueSparesMutation = useMutation({
    mutationFn: inventoryApi.issueSpares,
    onSuccess: () => {
      invalidateAll()
      setIsIssueOpen(false)
      showToast('success', 'Spares issued from GOOD_STOCK to field engineer custody.')
    },
    onError: (e: any) => showToast('error', e?.message || 'Failed to issue spares.'),
  })

  const settleMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: any }) => inventoryApi.settleSpares(id, data),
    onSuccess: () => {
      invalidateAll()
      setSettlingItem(null)
      showToast('success', 'Engineer custody updated and faulty returns routed to NEED_TO_REPAIR bin.')
    },
    onError: (e: any) => showToast('error', e?.message || 'Custody settlement failed.'),
  })

  const fatMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: any }) => inventoryApi.submitFatDecision(id, data),
    onSuccess: (res) => {
      invalidateAll()
      setSelectedFat(null)
      showToast(
        'success',
        res.status === 'Cleared'
          ? `FAT ${res.fat_number} Cleared (${res.certificate_ref}). Packing & Dispatch unlocked.`
          : `FAT ${res.fat_number} Failed — defective unit quarantined to NEED_TO_REPAIR bin.`
      )
    },
    onError: (e: any) => showToast('error', e?.message || 'Failed to record FAT decision.'),
  })

  const openAdjustModal = () => {
    setAdjWhId('')
    setAdjProductId('')
    setAdjBin('GOOD_STOCK')
    setAdjDelta('')
    setAdjRemarks('')
    setIsAdjustOpen(true)
  }

  const openWhModal = () => {
    setWhCode('')
    setWhName('')
    setWhType('Regional_Hub')
    setWhZoneId('')
    setWhStateId('')
    setWhCityId('')
    setWhPincode('')
    setWhAddress('')
    setIsWhOpen(true)
  }

  const openRequestModal = () => {
    setReqWhId('')
    setReqProdId('')
    setReqType('BIN_TRANSFER')
    setReqFromBin('NEED_TO_REPAIR')
    setReqToBin('GOOD_STOCK')
    setReqQty('')
    setReqReason('')
    setIsReqOpen(true)
  }

  const openIssueModal = () => {
    setIssWhId('')
    setIssProdId('')
    setIssEngId('')
    setIssQty('')
    setIssTicket('')
    setIssNotes('')
    setIsIssueOpen(true)
  }

  const openFatModal = (item: WarehouseFatInspection, defaultDecision: 'PASS' | 'FAIL') => {
    setSelectedFat(item)
    setFatDecision(defaultDecision)
    setFatSerial(item.serial_number || '')
    setFatCert(item.certificate_ref || '')
    setFatThd(item.thd_pct != null ? String(item.thd_pct) : '')
    setFatVoltage(item.load_voltage || '')
    setFatNotes(item.discharge_test_notes || '')
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-3.5 px-4 rounded-lg border border-zinc-200 shadow-2xs">
        <div>
          <h1 className="text-sm font-semibold tracking-tight text-zinc-900 flex items-center gap-2">
            <Boxes className="w-4 h-4 text-zinc-800" />
            Stock Bins, Spares Custody &amp; FAT Quality Gate
            <span className="text-[10px] font-mono bg-zinc-100 text-zinc-700 px-1.5 py-0.5 rounded border border-zinc-200">
              WH-01..04 · WH-13
            </span>
          </h1>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Segregated warehouse storage bins, circular field engineer spares custody loop, and mandatory FAT certification gate.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={openWhModal} className="h-8 text-xs border-zinc-300">
            <Building2 className="w-3.5 h-3.5 mr-1.5" />
            Add Warehouse
          </Button>
          <Button variant="outline" size="sm" onClick={openIssueModal} className="h-8 text-xs border-zinc-300">
            <UserCheck className="w-3.5 h-3.5 mr-1.5" />
            Issue Engineer Spares
          </Button>
          <Button variant="outline" size="sm" onClick={openRequestModal} className="h-8 text-xs border-zinc-300">
            <Wrench className="w-3.5 h-3.5 mr-1.5" />
            Bin Transfer / Discrepancy
          </Button>
          <Button size="sm" onClick={openAdjustModal} className="h-8 text-xs bg-zinc-900 hover:bg-black text-white">
            <Plus className="w-3.5 h-3.5 mr-1.5" />
            GRN / Stock Adjust
          </Button>
        </div>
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
          <button type="button" onClick={() => setFeedback(null)} className="font-bold px-1 cursor-pointer">
            ×
          </button>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">GOOD_STOCK Units</p>
              <p className="text-lg font-bold text-emerald-700 font-mono mt-0.5">
                {(overview?.bin_totals?.GOOD_STOCK ?? 0).toLocaleString('en-IN')}
              </p>
              <p className="text-[10px] text-zinc-500">{warehouses.length} active warehouse hubs</p>
            </div>
            <div className="w-8 h-8 rounded-md bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <Warehouse className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">NEED_TO_REPAIR / SCRAP</p>
              <p className="text-lg font-bold text-amber-700 font-mono mt-0.5">
                {overview?.bin_totals?.NEED_TO_REPAIR ?? 0} / {overview?.bin_totals?.SCRAP_STOCK ?? 0}
              </p>
              <p className="text-[10px] text-zinc-500">{overview?.pending_stock_requests ?? 0} pending request(s)</p>
            </div>
            <div className="w-8 h-8 rounded-md bg-amber-50 text-amber-700 flex items-center justify-center">
              <Wrench className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">FAT Gate Blocked (WH-13)</p>
              <p className="text-lg font-bold text-rose-700 font-mono mt-0.5">
                {overview?.fat_pending_blocks ?? 0} Pending
              </p>
              <p className="text-[10px] text-zinc-500">{overview?.fat_cleared_count ?? 0} cleared / exempt</p>
            </div>
            <div className="w-8 h-8 rounded-md bg-rose-50 text-rose-700 flex items-center justify-center">
              <Microscope className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-zinc-200 shadow-2xs">
          <CardContent className="p-3 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Engineer Spares Balance</p>
              <p className="text-lg font-bold text-blue-700 font-mono mt-0.5">
                {overview?.open_engineer_spares ?? 0} Units
              </p>
              <p className="text-[10px] text-zinc-500">Circular custody loop (WH-02)</p>
            </div>
            <div className="w-8 h-8 rounded-md bg-blue-50 text-blue-700 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Sub-Navigation */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-200 pb-2">
        {[
          { id: 'bins', label: '4-Bin Stock Matrix (WH-01/03)', count: bins.length },
          { id: 'fat', label: 'FAT Quality Gate (WH-13)', count: fatRows.filter((f) => f.status === 'Pending').length },
          { id: 'custody', label: 'Engineer Spares Custody (WH-02)', count: custody.filter((c) => c.status !== 'Closed').length },
          { id: 'requests', label: 'Discrepancy & Transfer Queue (WH-04)', count: requests.filter((r) => r.status === 'Pending').length },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveSubTab(tab.id as any)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeSubTab === tab.id
                ? 'bg-zinc-900 text-white'
                : 'bg-white text-zinc-600 border border-zinc-200 hover:bg-zinc-50'
            }`}
          >
            <span>{tab.label}</span>
            <span
              className={`text-[10px] font-mono px-1.5 rounded-full ${
                activeSubTab === tab.id ? 'bg-zinc-700 text-white' : 'bg-zinc-100 text-zinc-700'
              }`}
            >
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* TAB 1: BIN STOCK MATRIX */}
      {activeSubTab === 'bins' && (
        <div className="space-y-3">
          <Card className="border-zinc-200 shadow-2xs">
            <CardContent className="p-3 flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-zinc-400" />
                <Input
                  type="search"
                  aria-label="Search SKU, product or hub"
                  placeholder="Search SKU, product name, or warehouse..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-8 pl-8 text-xs bg-zinc-50/60"
                />
              </div>
              <Select
                aria-label="Filter by warehouse hub"
                value={whFilter}
                onChange={(e) => setWhFilter(e.target.value)}
                className="h-8 px-2.5 text-xs rounded-md border border-zinc-200 bg-zinc-50"
              >
                <option value="ALL">All Warehouses ({warehouses.length})</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filter by bin type"
                value={binFilter}
                onChange={(e) => setBinFilter(e.target.value)}
                className="h-8 px-2.5 text-xs rounded-md border border-zinc-200 bg-zinc-50"
              >
                <option value="ALL">All Bins</option>
                <option value="GOOD_STOCK">GOOD_STOCK</option>
                <option value="NEED_TO_REPAIR">NEED_TO_REPAIR</option>
                <option value="SCRAP_STOCK">SCRAP_STOCK</option>
                <option value="STANDBY_BUFFER">STANDBY_BUFFER</option>
              </Select>
            </CardContent>
          </Card>

          <Card className="border-zinc-200 shadow-2xs">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 text-center text-[11px]">#</TableHead>
                    <TableHead className="text-[11px]">Warehouse Hub</TableHead>
                    <TableHead className="text-[11px]">SKU &amp; Product</TableHead>
                    <TableHead className="text-[11px]">Bin Classification</TableHead>
                    <TableHead className="text-[11px] text-right">Quantity</TableHead>
                    <TableHead className="text-[11px] text-right">Weight (kg)</TableHead>
                    <TableHead className="text-[11px]">Remarks</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingBins ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-xs text-zinc-500">
                        Loading warehouse bin balances...
                      </TableCell>
                    </TableRow>
                  ) : bins.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-xs text-zinc-500">
                        No bin records match your filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    binsPagination.paginatedItems.map((b, idx) => (
                      <TableRow key={b.id}>
                        <TableCell className="text-center font-mono text-[11px] text-zinc-400 w-10">
                          {binsPagination.offset + idx + 1}
                        </TableCell>
                        <TableCell className="text-xs font-medium text-zinc-900">
                          <div>{b.warehouse_name}</div>
                          <div className="text-[10px] font-mono text-zinc-500">{b.warehouse_code}</div>
                        </TableCell>
                        <TableCell className="text-xs">
                          <div className="font-medium text-zinc-900">{b.product_name}</div>
                          <div className="text-[10px] font-mono text-zinc-500">{b.sku} · {b.category}</div>
                        </TableCell>
                        <TableCell>
                          <span className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-mono font-medium ${BIN_META[b.bin_type]?.tone || ''}`}>
                            {b.bin_type}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs font-mono font-bold text-right">
                          {b.quantity} <span className="font-normal text-zinc-500">{b.unit || 'pcs'}</span>
                        </TableCell>
                        <TableCell className="text-xs font-mono text-right text-zinc-600">
                          {Number(b.weight_kg || 0).toFixed(1)} kg
                        </TableCell>
                        <TableCell className="text-xs text-zinc-500 max-w-xs truncate" title={b.remarks || undefined}>
                          {b.remarks || '—'}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
            {binsPagination.totalItems > 0 && (
              <PaginationControls
                currentPage={binsPagination.currentPage}
                totalPages={binsPagination.totalPages}
                totalItems={binsPagination.totalItems}
                limit={binsPagination.limit}
                onPageChange={binsPagination.setPage}
                onLimitChange={binsPagination.setLimit}
              />
            )}
          </Card>
        </div>
      )}

      {/* TAB 2: WH-13 FAT QUALITY GATE */}
      {activeSubTab === 'fat' && (
        <Card className="border-zinc-200 shadow-2xs">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 text-center text-[11px]">#</TableHead>
                  <TableHead className="text-[11px]">FAT # / Dispatch</TableHead>
                  <TableHead className="text-[11px]">Customer &amp; Hub</TableHead>
                  <TableHead className="text-[11px]">Category / Policy</TableHead>
                  <TableHead className="text-[11px]">Test Telemetry</TableHead>
                  <TableHead className="text-[11px]">Gate Status</TableHead>
                  <TableHead className="text-[11px] text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fatPagination.paginatedItems.map((f, idx) => (
                  <TableRow key={f.id}>
                    <TableCell className="text-center font-mono text-[11px] text-zinc-400 w-10">
                      {fatPagination.offset + idx + 1}
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-mono font-semibold text-zinc-900">{f.fat_number}</div>
                      <div className="text-[10px] font-mono text-zinc-500">
                        {f.dispatch_number || 'Standalone'} {f.invoice_number ? `· ${f.invoice_number}` : ''}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-medium text-zinc-900">{f.customer_name || f.product_name || 'Warehouse Batch'}</div>
                      <div className="text-[10px] text-zinc-500">{f.warehouse_name}</div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <span className="inline-flex px-1.5 py-0.5 rounded bg-zinc-100 border border-zinc-200 text-[10px] font-mono">
                        {f.equipment_category}
                      </span>
                      <div className="text-[10px] text-zinc-500 mt-0.5">
                        {f.sampling_policy === '100_MANDATORY' ? '100% Mandatory FAT' : f.sampling_policy === 'SAMPLE_10_PCT' ? '10% Automated Sample' : 'Standard Check'}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">
                      {f.certificate_ref ? (
                        <div className="font-mono text-[11px] text-emerald-700">{f.certificate_ref}</div>
                      ) : (
                        <div className="text-[11px] text-zinc-400">Pending Certificate</div>
                      )}
                      {(f.thd_pct !== null || f.load_voltage) && (
                        <div className="text-[10px] text-zinc-500">
                          THD: {f.thd_pct ?? '—'}% · {f.load_voltage || '—'}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-medium ${
                          f.status === 'Cleared' || f.status === 'Exempt_Sample'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : f.status === 'Failed_Repair_Bin'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {f.status}
                      </span>
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {f.status === 'Pending' ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <Button size="sm" variant="outline" onClick={() => openFatModal(f, 'PASS')} className="h-7 px-2 text-[11px] border-emerald-300 text-emerald-800 hover:bg-emerald-50">
                            <ShieldCheck className="w-3 h-3 mr-1" /> Pass FAT
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => openFatModal(f, 'FAIL')} className="h-7 px-2 text-[11px] border-rose-300 text-rose-700 hover:bg-rose-50">
                            <AlertTriangle className="w-3 h-3 mr-1" /> Fail
                          </Button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-zinc-400">{f.inspected_by_name || 'Logged'}</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {fatPagination.totalItems > 0 && (
            <PaginationControls
              currentPage={fatPagination.currentPage}
              totalPages={fatPagination.totalPages}
              totalItems={fatPagination.totalItems}
              limit={fatPagination.limit}
              onPageChange={fatPagination.setPage}
              onLimitChange={fatPagination.setLimit}
            />
          )}
        </Card>
      )}

      {/* TAB 3: WH-02 ENGINEER SPARES CUSTODY */}
      {activeSubTab === 'custody' && (
        <Card className="border-zinc-200 shadow-2xs">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 text-center text-[11px]">#</TableHead>
                  <TableHead className="text-[11px]">Custody # / Ticket</TableHead>
                  <TableHead className="text-[11px]">Engineer &amp; Hub</TableHead>
                  <TableHead className="text-[11px]">Spare Item</TableHead>
                  <TableHead className="text-[11px] text-right">Issued / Open Balance</TableHead>
                  <TableHead className="text-[11px]">Returns Breakdown</TableHead>
                  <TableHead className="text-[11px]">Status</TableHead>
                  <TableHead className="text-[11px] text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {custodyPagination.paginatedItems.map((c, idx) => (
                  <TableRow key={c.id}>
                    <TableCell className="text-center font-mono text-[11px] text-zinc-400 w-10">
                      {custodyPagination.offset + idx + 1}
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-mono font-semibold text-zinc-900">{c.custody_number}</div>
                      <div className="text-[10px] font-mono text-zinc-500">{c.ticket_ref || 'General Van Buffer'}</div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-medium text-zinc-900">{c.engineer_name}</div>
                      <div className="text-[10px] text-zinc-500">{c.warehouse_name}</div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div>{c.product_name}</div>
                      <div className="text-[10px] font-mono text-zinc-500">{c.sku}</div>
                    </TableCell>
                    <TableCell className="text-xs font-mono text-right">
                      <span>{c.issued_qty}</span> /{' '}
                      <strong className={c.balance_qty > 0 ? 'text-blue-700' : 'text-zinc-500'}>{c.balance_qty}</strong>
                    </TableCell>
                    <TableCell className="text-[11px] text-zinc-600">
                      Used: {c.consumed_qty} · Good: {c.returned_good_qty} · Repair: {c.returned_repair_qty}
                    </TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-medium ${
                          c.status === 'Closed'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-blue-50 text-blue-800 border-blue-200'
                        }`}
                      >
                        {c.status}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      {c.balance_qty > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSettlingItem(c)
                            setSettleConsume('')
                            setSettleGood('')
                            setSettleRepair('')
                          }}
                          className="h-7 px-2 text-[11px]"
                        >
                          <ClipboardCheck className="w-3 h-3 mr-1" /> Settle / Return
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {custodyPagination.totalItems > 0 && (
            <PaginationControls
              currentPage={custodyPagination.currentPage}
              totalPages={custodyPagination.totalPages}
              totalItems={custodyPagination.totalItems}
              limit={custodyPagination.limit}
              onPageChange={custodyPagination.setPage}
              onLimitChange={custodyPagination.setLimit}
            />
          )}
        </Card>
      )}

      {/* TAB 4: WH-01/04 DISCREPANCY & TRANSFER REQUESTS */}
      {activeSubTab === 'requests' && (
        <Card className="border-zinc-200 shadow-2xs">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 text-center text-[11px]">#</TableHead>
                  <TableHead className="text-[11px]">Request #</TableHead>
                  <TableHead className="text-[11px]">Hub &amp; Product</TableHead>
                  <TableHead className="text-[11px]">Bin Flow</TableHead>
                  <TableHead className="text-[11px] text-right">Qty Delta</TableHead>
                  <TableHead className="text-[11px]">Reason</TableHead>
                  <TableHead className="text-[11px]">Status</TableHead>
                  <TableHead className="text-[11px] text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {requestsPagination.paginatedItems.map((r, idx) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-center font-mono text-[11px] text-zinc-400 w-10">
                      {requestsPagination.offset + idx + 1}
                    </TableCell>
                    <TableCell className="text-xs font-mono font-semibold">{r.request_number}</TableCell>
                    <TableCell className="text-xs">
                      <div className="font-medium text-zinc-900">{r.product_name}</div>
                      <div className="text-[10px] text-zinc-500">{r.warehouse_name} · by {r.requested_by_name}</div>
                    </TableCell>
                    <TableCell className="text-[11px] font-mono">
                      {r.from_bin} {r.to_bin ? `→ ${r.to_bin}` : ''}
                    </TableCell>
                    <TableCell className="text-xs font-mono font-bold text-right">{r.quantity_delta}</TableCell>
                    <TableCell className="text-xs text-zinc-600 max-w-xs truncate">{r.reason}</TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-medium ${
                          r.status === 'Approved'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : r.status === 'Rejected'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {r.status}
                      </span>
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {r.status === 'Pending' && canApprove ? (
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="outline" onClick={() => decideReqMutation.mutate({ id: r.id, decision: 'APPROVE' })} className="h-7 px-2 text-[11px] border-emerald-300 text-emerald-800">
                            Approve
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => decideReqMutation.mutate({ id: r.id, decision: 'REJECT' })} className="h-7 px-2 text-[11px] border-rose-300 text-rose-700">
                            Reject
                          </Button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-zinc-400">{r.approved_by_name || '—'}</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {requestsPagination.totalItems > 0 && (
            <PaginationControls
              currentPage={requestsPagination.currentPage}
              totalPages={requestsPagination.totalPages}
              totalItems={requestsPagination.totalItems}
              limit={requestsPagination.limit}
              onPageChange={requestsPagination.setPage}
              onLimitChange={requestsPagination.setLimit}
            />
          )}
        </Card>
      )}

      {/* Modal: GRN / Bin Adjustment */}
      <Dialog open={isAdjustOpen} onClose={() => setIsAdjustOpen(false)} maxWidth="max-w-md" ariaLabel="Adjust bin stock">
        <DialogHeader>
          <DialogTitle>GRN Inward / Direct Bin Adjustment</DialogTitle>
          <DialogDescription>Record received units or adjust a physical storage bin quantity.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            adjustMutation.mutate({
              warehouse_id: Number(adjWhId),
              product_id: Number(adjProductId),
              bin_type: adjBin,
              quantity_delta: parseInt(adjDelta, 10) || 0,
              remarks: adjRemarks,
            })
          }}
          className="space-y-3 py-2"
        >
          <div>
            <Label htmlFor={`${baseId}-adj-wh`} className="text-xs">Warehouse Hub *</Label>
            <Select id={`${baseId}-adj-wh`} value={adjWhId} onChange={(e) => setAdjWhId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
              <option value="">-- Select Warehouse --</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </Select>
          </div>
          <div>
            <Label htmlFor={`${baseId}-adj-prod`} className="text-xs">Product / SKU *</Label>
            <Select id={`${baseId}-adj-prod`} value={adjProductId} onChange={(e) => setAdjProductId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
              <option value="">-- Select Product --</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-adj-bin`} className="text-xs">Target Bin</Label>
              <Select id={`${baseId}-adj-bin`} value={adjBin} onChange={(e) => setAdjBin(e.target.value as StockBinType)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1">
                {Object.keys(BIN_META).map((b) => <option key={b} value={b}>{b}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor={`${baseId}-adj-delta`} className="text-xs">Quantity Delta (+/-) *</Label>
              <Input id={`${baseId}-adj-delta`} type="number" value={adjDelta} onChange={(e) => setAdjDelta(e.target.value)} placeholder="Enter +/- quantity" className="h-8 text-xs mt-1" required />
            </div>
          </div>
          <div>
            <Label htmlFor={`${baseId}-adj-rem`} className="text-xs">Remarks *</Label>
            <Input id={`${baseId}-adj-rem`} value={adjRemarks} onChange={(e) => setAdjRemarks(e.target.value)} placeholder="Enter GRN reference or audit notes" className="h-8 text-xs mt-1" required />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsAdjustOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={adjustMutation.isPending}>Save Stock</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Modal: Discrepancy / Transfer Request */}
      <Dialog open={isReqOpen} onClose={() => setIsReqOpen(false)} maxWidth="max-w-md" ariaLabel="Stock discrepancy or bin transfer">
        <DialogHeader>
          <DialogTitle>Log Stock Discrepancy / Bin Transfer</DialogTitle>
          <DialogDescription>Requires Operations L2/Manager approval before shifting bin counts.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            reqMutation.mutate({
              warehouse_id: Number(reqWhId),
              product_id: Number(reqProdId),
              request_type: reqType,
              from_bin: reqFromBin,
              to_bin: reqType === 'BIN_TRANSFER' ? reqToBin : undefined,
              quantity_delta: parseInt(reqQty, 10) || 1,
              reason: reqReason,
            })
          }}
          className="space-y-3 py-2"
        >
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-req-wh`} className="text-xs">Warehouse Hub *</Label>
              <Select id={`${baseId}-req-wh`} value={reqWhId} onChange={(e) => setReqWhId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
                <option value="">-- Select Warehouse --</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor={`${baseId}-req-type`} className="text-xs">Request Type</Label>
              <Select id={`${baseId}-req-type`} value={reqType} onChange={(e) => setReqType(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1">
                <option value="BIN_TRANSFER">BIN_TRANSFER (e.g. Repair → Good)</option>
                <option value="DISCREPANCY">DISCREPANCY (Cycle Count +/-)</option>
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor={`${baseId}-req-prod`} className="text-xs">Product *</Label>
            <Select id={`${baseId}-req-prod`} value={reqProdId} onChange={(e) => setReqProdId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
              <option value="">-- Select Product --</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label htmlFor={`${baseId}-req-from`} className="text-xs">From Bin</Label>
              <Select id={`${baseId}-req-from`} value={reqFromBin} onChange={(e) => setReqFromBin(e.target.value as StockBinType)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1">
                {Object.keys(BIN_META).map((b) => <option key={b} value={b}>{b}</option>)}
              </Select>
            </div>
            {reqType === 'BIN_TRANSFER' && (
              <div>
                <Label htmlFor={`${baseId}-req-to`} className="text-xs">To Bin</Label>
                <Select id={`${baseId}-req-to`} value={reqToBin} onChange={(e) => setReqToBin(e.target.value as StockBinType)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1">
                  {Object.keys(BIN_META).map((b) => <option key={b} value={b}>{b}</option>)}
                </Select>
              </div>
            )}
            <div>
              <Label htmlFor={`${baseId}-req-qty`} className="text-xs">Quantity *</Label>
              <Input id={`${baseId}-req-qty`} type="number" value={reqQty} onChange={(e) => setReqQty(e.target.value)} placeholder="Enter quantity" className="h-8 text-xs mt-1" required />
            </div>
          </div>
          <div>
            <Label htmlFor={`${baseId}-req-reason`} className="text-xs">Reason *</Label>
            <Input id={`${baseId}-req-reason`} value={reqReason} onChange={(e) => setReqReason(e.target.value)} placeholder="Enter discrepancy or transfer rationale" className="h-8 text-xs mt-1" required />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsReqOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={reqMutation.isPending}>Submit Request</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Modal: Issue Spares to Engineer (WH-02) */}
      <Dialog open={isIssueOpen} onClose={() => setIsIssueOpen(false)} maxWidth="max-w-md" ariaLabel="Issue engineer spares">
        <DialogHeader>
          <DialogTitle>Issue Spares to Field Engineer (WH-02)</DialogTitle>
          <DialogDescription>Deducts from GOOD_STOCK and adds to the engineer&apos;s circular custody balance.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            issueSparesMutation.mutate({
              warehouse_id: Number(issWhId),
              product_id: Number(issProdId),
              engineer_id: Number(issEngId),
              issued_qty: parseInt(issQty, 10) || 1,
              ticket_ref: issTicket || undefined,
              notes: issNotes || undefined,
            })
          }}
          className="space-y-3 py-2"
        >
          <div>
            <Label htmlFor={`${baseId}-iss-wh`} className="text-xs">Issuing Hub *</Label>
            <Select id={`${baseId}-iss-wh`} value={issWhId} onChange={(e) => setIssWhId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
              <option value="">-- Select Issuing Warehouse --</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </Select>
          </div>
          <div>
            <Label htmlFor={`${baseId}-iss-eng`} className="text-xs">Technician / Engineer *</Label>
            <Select id={`${baseId}-iss-eng`} value={issEngId} onChange={(e) => setIssEngId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
              <option value="">-- Select Engineer from Users DB --</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.role_type})</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <Label htmlFor={`${baseId}-iss-prod`} className="text-xs">Spare Part / Item *</Label>
              <Select id={`${baseId}-iss-prod`} value={issProdId} onChange={(e) => setIssProdId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1" required>
                <option value="">-- Select Product --</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor={`${baseId}-iss-qty`} className="text-xs">Qty *</Label>
              <Input id={`${baseId}-iss-qty`} type="number" min="1" value={issQty} onChange={(e) => setIssQty(e.target.value)} placeholder="Qty" className="h-8 text-xs mt-1" required />
            </div>
          </div>
          <div>
            <Label htmlFor={`${baseId}-iss-tkt`} className="text-xs">Service Ticket Ref</Label>
            <Input id={`${baseId}-iss-tkt`} value={issTicket} onChange={(e) => setIssTicket(e.target.value)} placeholder="Optional ticket / FSR reference" className="h-8 text-xs mt-1" />
          </div>
          <div>
            <Label htmlFor={`${baseId}-iss-notes`} className="text-xs">Notes</Label>
            <Input id={`${baseId}-iss-notes`} value={issNotes} onChange={(e) => setIssNotes(e.target.value)} className="h-8 text-xs mt-1" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsIssueOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={issueSparesMutation.isPending}>Issue Spares</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Modal: Settle Custody */}
      <Dialog open={Boolean(settlingItem)} onClose={() => setSettlingItem(null)} maxWidth="max-w-sm" ariaLabel="Settle engineer custody">
        <DialogHeader>
          <DialogTitle>Settle Spares Custody ({settlingItem?.custody_number})</DialogTitle>
          <DialogDescription>Open balance: {settlingItem?.balance_qty} units held by {settlingItem?.engineer_name}.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!settlingItem) return
            settleMutation.mutate({
              id: settlingItem.id,
              data: {
                consumed_delta: parseInt(settleConsume, 10) || 0,
                returned_good_delta: parseInt(settleGood, 10) || 0,
                returned_repair_delta: parseInt(settleRepair, 10) || 0,
              },
            })
          }}
          className="space-y-3 py-2"
        >
          <div>
            <Label htmlFor={`${baseId}-set-cons`} className="text-xs">Installed / Consumed on FSR</Label>
            <Input id={`${baseId}-set-cons`} type="number" min="0" value={settleConsume} onChange={(e) => setSettleConsume(e.target.value)} className="h-8 text-xs mt-1" />
          </div>
          <div>
            <Label htmlFor={`${baseId}-set-good`} className="text-xs">Returned Unused (→ GOOD_STOCK)</Label>
            <Input id={`${baseId}-set-good`} type="number" min="0" value={settleGood} onChange={(e) => setSettleGood(e.target.value)} className="h-8 text-xs mt-1" />
          </div>
          <div>
            <Label htmlFor={`${baseId}-set-rep`} className="text-xs">Returned Faulty (→ NEED_TO_REPAIR Bin)</Label>
            <Input id={`${baseId}-set-rep`} type="number" min="0" value={settleRepair} onChange={(e) => setSettleRepair(e.target.value)} className="h-8 text-xs mt-1" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSettlingItem(null)}>Cancel</Button>
            <Button type="submit" disabled={settleMutation.isPending}>Record Return</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Modal: FAT QA Inspection (WH-13) */}
      <Dialog open={Boolean(selectedFat)} onClose={() => setSelectedFat(null)} maxWidth="max-w-md" ariaLabel="FAT Quality Gate Inspection">
        <DialogHeader>
          <DialogTitle>WH-13 FAT Quality Gate — {selectedFat?.fat_number}</DialogTitle>
          <DialogDescription>
            {fatDecision === 'PASS'
              ? 'Certify FAT waveforms/discharge tests to unlock packing labels.'
              : 'Fail unit & quarantine automatically into NEED_TO_REPAIR bin.'}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!selectedFat) return
            fatMutation.mutate({
              id: selectedFat.id,
              data: {
                decision: fatDecision,
                serial_number: fatSerial || undefined,
                certificate_ref: fatCert || undefined,
                thd_pct: fatThd !== '' ? parseFloat(fatThd) : undefined,
                load_voltage: fatVoltage || undefined,
                discharge_test_notes: fatNotes || undefined,
              },
            })
          }}
          className="space-y-3 py-2"
        >
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-fat-dec`} className="text-xs">QA Decision</Label>
              <Select id={`${baseId}-fat-dec`} value={fatDecision} onChange={(e) => setFatDecision(e.target.value as 'PASS' | 'FAIL')} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1">
                <option value="PASS">PASS (Clear for Packing)</option>
                <option value="FAIL">FAIL (Move to NEED_TO_REPAIR)</option>
              </Select>
            </div>
            <div>
              <Label htmlFor={`${baseId}-fat-ser`} className="text-xs">Unit Serial #</Label>
              <Input id={`${baseId}-fat-ser`} value={fatSerial} onChange={(e) => setFatSerial(e.target.value)} placeholder="Enter tested serial number" className="h-8 text-xs font-mono mt-1" />
            </div>
          </div>
          {fatDecision === 'PASS' && (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label htmlFor={`${baseId}-fat-thd`} className="text-xs">THD % (&lt;3%)</Label>
                <Input id={`${baseId}-fat-thd`} type="number" step="0.1" value={fatThd} onChange={(e) => setFatThd(e.target.value)} placeholder="e.g. < 3.0" className="h-8 text-xs font-mono mt-1" />
              </div>
              <div>
                <Label htmlFor={`${baseId}-fat-volt`} className="text-xs">Load Voltage</Label>
                <Input id={`${baseId}-fat-volt`} value={fatVoltage} onChange={(e) => setFatVoltage(e.target.value)} placeholder="Measured voltage" className="h-8 text-xs mt-1" />
              </div>
              <div>
                <Label htmlFor={`${baseId}-fat-cert`} className="text-xs">Cert Ref</Label>
                <Input id={`${baseId}-fat-cert`} value={fatCert} onChange={(e) => setFatCert(e.target.value)} placeholder="Blank to auto-generate" className="h-8 text-xs font-mono mt-1" />
              </div>
            </div>
          )}
          <div>
            <Label htmlFor={`${baseId}-fat-notes`} className="text-xs">
              {fatDecision === 'PASS' ? 'Waveform / Impedance Test Notes' : 'Mandatory Defect Reason'}
            </Label>
            <textarea
              id={`${baseId}-fat-notes`}
              rows={2}
              value={fatNotes}
              onChange={(e) => setFatNotes(e.target.value)}
              required={fatDecision === 'FAIL'}
              className="w-full text-xs p-2 rounded-md border border-zinc-200 mt-1 resize-none"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSelectedFat(null)}>Cancel</Button>
            <Button type="submit" disabled={fatMutation.isPending} className={fatDecision === 'FAIL' ? 'bg-rose-600 hover:bg-rose-700 text-white' : ''}>
              {fatDecision === 'PASS' ? 'Certify & Unlock Dispatch' : 'Reject to Repair Bin'}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Modal: Register Warehouse Hub (DB Geo-linked) */}
      <Dialog open={isWhOpen} onClose={() => setIsWhOpen(false)} maxWidth="max-w-md" ariaLabel="Add warehouse hub">
        <DialogHeader>
          <DialogTitle>Register Warehouse / Hub</DialogTitle>
          <DialogDescription>Stores a physical hub linked to Zone, State, and City master records.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            whMutation.mutate({
              code: whCode,
              name: whName,
              hub_type: whType,
              zone_id: whZoneId ? Number(whZoneId) : null,
              state_id: whStateId ? Number(whStateId) : null,
              city_id: whCityId ? Number(whCityId) : null,
              pincode: whPincode || null,
              address: whAddress || null,
            })
          }}
          className="space-y-3 py-2"
        >
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor={`${baseId}-whcode`} className="text-xs">Hub Code *</Label>
              <Input id={`${baseId}-whcode`} value={whCode} onChange={(e) => setWhCode(e.target.value.toUpperCase())} placeholder="Unique hub code" className="h-8 text-xs font-mono mt-1" required />
            </div>
            <div>
              <Label htmlFor={`${baseId}-whtype`} className="text-xs">Hub Classification</Label>
              <Select id={`${baseId}-whtype`} value={whType} onChange={(e) => setWhType(e.target.value as any)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1">
                <option value="Factory_Hub">Factory_Hub</option>
                <option value="Regional_Hub">Regional_Hub</option>
                <option value="Branch_Store">Branch_Store</option>
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor={`${baseId}-whname`} className="text-xs">Warehouse Name *</Label>
            <Input id={`${baseId}-whname`} value={whName} onChange={(e) => setWhName(e.target.value)} placeholder="Enter facility name" className="h-8 text-xs mt-1" required />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label htmlFor={`${baseId}-whz`} className="text-xs">Zone</Label>
              <Select id={`${baseId}-whz`} value={whZoneId} onChange={(e) => setWhZoneId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1">
                <option value="">Select Zone</option>
                {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor={`${baseId}-whs`} className="text-xs">State</Label>
              <Select
                id={`${baseId}-whs`}
                value={whStateId}
                onChange={(e) => {
                  setWhStateId(e.target.value)
                  setWhCityId('')
                }}
                className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1"
              >
                <option value="">Select State</option>
                {states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor={`${baseId}-whc`} className="text-xs">City</Label>
              <Select id={`${baseId}-whc`} value={whCityId} onChange={(e) => setWhCityId(e.target.value)} className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1">
                <option value="">Select City</option>
                {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <Label htmlFor={`${baseId}-whpin`} className="text-xs">Pincode</Label>
              <Input id={`${baseId}-whpin`} value={whPincode} onChange={(e) => setWhPincode(e.target.value)} placeholder="6-digit PIN" className="h-8 text-xs font-mono mt-1" />
            </div>
            <div className="col-span-2">
              <Label htmlFor={`${baseId}-whaddr`} className="text-xs">Address</Label>
              <Input id={`${baseId}-whaddr`} value={whAddress} onChange={(e) => setWhAddress(e.target.value)} placeholder="Industrial park / street address" className="h-8 text-xs mt-1" />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsWhOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={whMutation.isPending}>Save Warehouse</Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  )
}
