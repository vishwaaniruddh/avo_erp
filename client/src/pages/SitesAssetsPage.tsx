import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  FileSpreadsheet,
  MapPin,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react'
import { approvalApi, customerApi, identityApi, mastersApi, productApi, siteAssetApi } from '@/api/services'
import type { CustomerSite, SiteAsset } from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PaginationControls } from '@/components/ui/pagination'
import { Select } from '@/components/ui/searchable-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { trackDownload } from '@/lib/telemetry'
import { formatCurrency } from '@/lib/utils'

type SitesTab = 'sites' | 'temp' | 'bulk'

export function SitesAssetsPage() {
  const location = useLocation()
  const queryClient = useQueryClient()
  const initialTab: SitesTab = location.pathname.includes('temp-sites') ? 'temp' : 'sites'

  const [tab, setTab] = useState<SitesTab>(initialTab)
  const [search, setSearch] = useState('')
  const [coverageFilter, setCoverageFilter] = useState('ALL')
  const [bucketFilter, setBucketFilter] = useState('')
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const [selectedSiteId, setSelectedSiteId] = useState<number | null>(null)
  const [showCreateSite, setShowCreateSite] = useState(false)
  const [atmLookupLoading, setAtmLookupLoading] = useState(false)
  const [pinLookupLoading, setPinLookupLoading] = useState(false)
  const [newSite, setNewSite] = useState({
    customer_id: '',
    site_code: '',
    site_name: '',
    vertical: 'Banking',
    coverage_type: 'Warranty',
    po_number: '',
    po_date: new Date().toISOString().slice(0, 10),
    do_number: '',
    do_date: new Date().toISOString().slice(0, 10),
    delivery_mode: 'site_del',
    site_category: 'sales',
    pm_interval_months: '3',
    buyer_address: '',
    buyer_gstin: '',
    salesperson_name: '',
    sites_batch_count: '1',
    bank_end_user: '',
    area_landmark: '',
    pincode: '',
    city_name: '',
    branch_id: '',
    branch_name: '',
    state_name: '',
    address: '',
    spoc_name: '',
    spoc_phone: '',
    spoc_email: '',
    others_description: '',
    others_rate: '0',
    has_buyback: false,
    buyback_details: '',
    buyback_amount_inr: '0',
    coverage_start: new Date().toISOString().slice(0, 10),
    coverage_end: '',
  })
  const [siteAssetRows, setSiteAssetRows] = useState<
    {
      category_id: string
      asset_category: string
      model_spec_id: string
      product_name: string
      quantity: string
      warranty_months: string
      warranty_start: string
      warranty_end: string
      unit_rate_inr: string
      buyback_rate_inr: string
      serial_number: string
    }[]
  >([
    {
      category_id: '1',
      asset_category: 'UPS',
      model_spec_id: '',
      product_name: '',
      quantity: '1',
      warranty_months: '12',
      warranty_start: new Date().toISOString().slice(0, 10),
      warranty_end: '',
      unit_rate_inr: '0',
      buyback_rate_inr: '0',
      serial_number: '',
    },
  ])

  const [showAddAsset, setShowAddAsset] = useState(false)
  const [newAsset, setNewAsset] = useState({
    product_id: '',
    product_name: '',
    serial_number: '',
    capacity_kva: '',
    coverage_status: 'IN_WARRANTY',
    warranty_end: '',
    amc_end: '',
    rate_card_per_visit_inr: '2500',
  })

  const [mcAssetTarget, setMcAssetTarget] = useState<SiteAsset | null>(null)
  const [mcNextStatus, setMcNextStatus] = useState('AMC_ACTIVE')
  const [mcNextEndDate, setMcNextEndDate] = useState('')

  const [assignEngId, setAssignEngId] = useState('')
  const [assignRoleTag, setAssignRoleTag] = useState('Primary')

  const [showCreateTemp, setShowCreateTemp] = useState(false)
  const [newTemp, setNewTemp] = useState({
    subject: '',
    customer_name: '',
    po_number: '',
    atm_site_id: '',
    bank_end_user: '',
    area_landmark: '',
    city_name: '',
    pincode: '',
    branch_id: '',
    branch_name: 'Central',
    state_name: '',
    address: '',
    site_classification: 'goodwill',
    call_type: 'service',
    problem_category: 'UPS Down',
    reported_asset_model: '',
    reported_serial: '',
    reported_issue: 'UPS Down',
    contact_person: '',
    contact_phone: '',
    contact_email: '',
    whatsapp_numbers: '',
    cc_emails: '',
    approved_by: '',
    temp_reason: '',
    estimated_cost_to_serve_inr: '2500',
  })

  const [convertTempId, setConvertTempId] = useState<number | null>(null)
  const [convertCustId, setConvertCustId] = useState('')
  const [convertCoverageType, setConvertCoverageType] = useState('AMC')
  const [convertPoNumber, setConvertPoNumber] = useState('')

  const [closeTempId, setCloseTempId] = useState<number | null>(null)
  const [closeReason, setCloseReason] = useState('COMPETITOR_AWARDED')
  const [closeDues, setCloseDues] = useState('0')
  const [closeNotes, setCloseNotes] = useState('')

  const [csvText, setCsvText] = useState(
    'customer_id,site_code,site_name,vertical,coverage_type,pincode,serial_number,product_name\n1,SOL-MUM-101,HQ Backup Power Room,Banking,AMC,400001,AVO-2026-0091,AVO Online 10KVA UPS'
  )
  const [atomicRollback, setAtomicRollback] = useState(true)

  const sitesQuery = useQuery({
    queryKey: ['sites-list', page, limit, search, coverageFilter],
    queryFn: () =>
      siteAssetApi.listSites({
        page,
        limit,
        search: search || undefined,
        coverage_type: coverageFilter !== 'ALL' ? coverageFilter : undefined,
      }),
    enabled: tab === 'sites',
  })

  const siteDetailQuery = useQuery({
    queryKey: ['site-detail', selectedSiteId],
    queryFn: () => siteAssetApi.getSite(selectedSiteId!),
    enabled: selectedSiteId !== null,
  })

  const tempSitesQuery = useQuery({
    queryKey: ['temp-sites-list', page, limit, bucketFilter, search],
    queryFn: () =>
      siteAssetApi.listTempSites({
        page,
        limit,
        bucket: bucketFilter || undefined,
        search: search || undefined,
      }),
    enabled: tab === 'temp',
  })

  const { data: customersRes } = useQuery({
    queryKey: ['sites-customers-opt'],
    queryFn: () => customerApi.getAll({ page: 1, limit: 20 }),
    enabled: showCreateSite || showCreateTemp || convertTempId !== null,
    staleTime: 60000,
  })
  const { data: productsRes } = useQuery({
    queryKey: ['sites-products-opt'],
    queryFn: () => productApi.getAll({ page: 1, limit: 20 }),
    enabled: showCreateSite,
    staleTime: 60000,
  })
  const { data: usersList } = useQuery({
    queryKey: ['sites-users-opt'],
    queryFn: identityApi.getUsers,
    enabled: selectedSiteId !== null,
    staleTime: 60000,
  })
  const { data: formMeta } = useQuery({
    queryKey: ['sites-form-metadata'],
    queryFn: siteAssetApi.getFormMetadata,
    enabled: showCreateSite || showCreateTemp,
    staleTime: 60000,
  })
  const { data: erpStates = [] } = useQuery({
    queryKey: ['masters-states-all'],
    queryFn: () => mastersApi.getStates(),
    enabled: showCreateSite || showCreateTemp,
    staleTime: 300000,
  })

  const customers = Array.isArray(customersRes) ? customersRes : customersRes?.data || []
  const metaCustomers = formMeta?.customers?.length ? formMeta.customers : customers
  const products = Array.isArray(productsRes) ? productsRes : productsRes?.data || []
  const assetCategories = formMeta?.asset_categories || []
  const assetSpecs = formMeta?.asset_specs || []
  const avoBranches = formMeta?.branches || []
  const allStates = formMeta?.states || []
  const salespersons = formMeta?.salespersons || []

  // Resolve ERP state_id from chosen state_name (supports branch-filtered legacy state names & pincode prefill)
  const siteStateId = useMemo(() => {
    const target = newSite.state_name.trim().toLowerCase()
    if (!target) return 0
    return erpStates.find((s) => s.name.toLowerCase() === target)?.id || 0
  }, [erpStates, newSite.state_name])

  const { data: siteCities = [] } = useQuery({
    queryKey: ['site-cities-by-state', siteStateId],
    queryFn: () => mastersApi.getCities({ state_id: siteStateId }),
    enabled: showCreateSite && siteStateId > 0,
    staleTime: 300000,
  })

  const tempStateId = useMemo(() => {
    const target = newTemp.state_name.trim().toLowerCase()
    if (!target) return 0
    return erpStates.find((s) => s.name.toLowerCase() === target)?.id || 0
  }, [erpStates, newTemp.state_name])

  const { data: tempCities = [] } = useQuery({
    queryKey: ['temp-cities-by-state', tempStateId],
    queryFn: () => mastersApi.getCities({ state_id: tempStateId }),
    enabled: showCreateTemp && tempStateId > 0,
    staleTime: 300000,
  })
  const engineers = useMemo(
    () => (usersList || []).filter((u) => ['Service Field', 'Operations/Warehouse', 'Service Desk', 'Admin'].includes(u.role_type || '')),
    [usersList]
  )

  const handleAtmLookup = async () => {
    if (!newSite.site_code.trim()) return
    setAtmLookupLoading(true)
    try {
      const res = await siteAssetApi.lookupAtm(newSite.site_code.trim())
      if (res.found && res.site) {
        setNewSite((prev) => ({
          ...prev,
          bank_end_user: res.site?.bank_end_user || prev.bank_end_user,
          site_name: res.site?.site_name || res.site?.bank_end_user || prev.site_name,
          area_landmark: res.site?.area_landmark || prev.area_landmark,
          pincode: res.site?.pincode || prev.pincode,
          city_name: res.site?.city_name || prev.city_name,
          state_name: res.site?.state_name || prev.state_name,
          address: res.site?.address || prev.address,
        }))
        setFeedback({ type: 'ok', text: `Existing site details prefilled from ${res.source}.` })
      } else {
        setFeedback({ type: 'ok', text: `Site/SOL ID '${newSite.site_code}' is available for new registration.` })
      }
    } finally {
      setAtmLookupLoading(false)
    }
  }

  const handlePincodeAutoGeo = async (pinVal: string, target: 'site' | 'temp') => {
    if (pinVal.trim().length !== 6) return
    setPinLookupLoading(true)
    try {
      const res = await mastersApi.lookupPincode(pinVal.trim())
      if (res?.pincode_master) {
        const pm = res.pincode_master
        if (target === 'site') {
          setNewSite((prev) => ({
            ...prev,
            city_name: pm.resolved_city_name || pm.district_name || prev.city_name,
            state_name: pm.resolved_state_name || pm.state_name || prev.state_name,
            area_landmark: pm.primary_office || prev.area_landmark,
          }))
        } else {
          setNewTemp((prev) => ({
            ...prev,
            city_name: pm.resolved_city_name || pm.district_name || prev.city_name,
            state_name: pm.resolved_state_name || pm.state_name || prev.state_name,
            area_landmark: pm.primary_office || prev.area_landmark,
          }))
        }
      }
    } catch {
      // ignore invalid pincode
    } finally {
      setPinLookupLoading(false)
    }
  }

  const createSiteMut = useMutation({
    mutationFn: () =>
      siteAssetApi.createSite({
        ...newSite,
        customer_id: Number(newSite.customer_id),
        pm_interval_months: Number(newSite.pm_interval_months) || 3,
        sites_batch_count: Number(newSite.sites_batch_count) || 1,
        branch_id: newSite.branch_id ? Number(newSite.branch_id) : null,
        others_rate: Number(newSite.others_rate) || 0,
        buyback_amount_inr: Number(newSite.buyback_amount_inr) || 0,
        coverage_type: newSite.site_category === 'AMC' ? 'AMC' : newSite.coverage_type,
        assets: siteAssetRows.map((row) => ({
          asset_category: row.asset_category,
          model_spec_id: row.model_spec_id ? Number(row.model_spec_id) : undefined,
          product_name: row.product_name,
          quantity: Number(row.quantity) || 1,
          warranty_months: Number(row.warranty_months) || 12,
          warranty_start: row.warranty_start || undefined,
          warranty_end: row.warranty_end || undefined,
          unit_rate_inr: Number(row.unit_rate_inr) || 0,
          buyback_rate_inr: Number(row.buyback_rate_inr) || 0,
          serial_number: row.serial_number || undefined,
        })),
      } as any),
    onSuccess: (res) => {
      setFeedback({ type: 'ok', text: `Site ${res.site.site_code} & assets registered cleanly.` })
      setShowCreateSite(false)
      setSelectedSiteId(res.site.id)
      queryClient.invalidateQueries({ queryKey: ['sites-list'] })
    },
    onError: (e: any) => setFeedback({ type: 'err', text: e?.message || e?.response?.data?.message || 'Failed to create site.' }),
  })

  const addAssetMut = useMutation({
    mutationFn: () =>
      siteAssetApi.addAsset(selectedSiteId!, {
        ...newAsset,
        product_id: newAsset.product_id ? Number(newAsset.product_id) : null,
        rate_card_per_visit_inr: Number(newAsset.rate_card_per_visit_inr) || 2500,
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Serialized asset added to dual-column warranty matrix.' })
      setShowAddAsset(false)
      queryClient.invalidateQueries({ queryKey: ['site-detail', selectedSiteId] })
      queryClient.invalidateQueries({ queryKey: ['sites-list'] })
    },
    onError: (e: any) => setFeedback({ type: 'err', text: e?.message || e?.response?.data?.message || 'Failed to add asset.' }),
  })

  const mcWarrantyMut = useMutation({
    mutationFn: () =>
      approvalApi.submitRequest({
        chain_code: 'MC_WARRANTY_DATES',
        entity_type: 'SiteAsset',
        entity_id: String(mcAssetTarget!.id),
        entity_ref: mcAssetTarget!.serial_number,
        subject: `Maker-Checker Warranty/AMC Update: ${mcAssetTarget!.serial_number}`,
        monetary_value_inr: Number(mcAssetTarget!.rate_card_per_visit_inr || 2500),
        remarks: `Requested change from ${mcAssetTarget!.coverage_status} to ${mcNextStatus}`,
        diff_payload: {
          old: {
            coverage_status: mcAssetTarget!.coverage_status,
            warranty_end: mcAssetTarget!.warranty_end,
            amc_end: mcAssetTarget!.amc_end,
          },
          new: {
            coverage_status: mcNextStatus,
            amc_end: mcNextEndDate || undefined,
          },
        },
      }),
    onSuccess: (req) => {
      setFeedback({ type: 'ok', text: `Submitted Maker-Checker request ${req.request_id} into SS3 Inbox.` })
      setMcAssetTarget(null)
      queryClient.invalidateQueries({ queryKey: ['site-detail', selectedSiteId] })
    },
    onError: (e: any) => setFeedback({ type: 'err', text: e?.message || 'Failed to submit Maker-Checker edit.' }),
  })

  const assignEngMut = useMutation({
    mutationFn: () =>
      siteAssetApi.assignEngineer(selectedSiteId!, {
        engineer_user_id: Number(assignEngId),
        role_tag: assignRoleTag,
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Engineer mapped with geo-distance score.' })
      queryClient.invalidateQueries({ queryKey: ['site-detail', selectedSiteId] })
      queryClient.invalidateQueries({ queryKey: ['sites-list'] })
    },
    onError: (e: any) => setFeedback({ type: 'err', text: e?.message || 'Failed to assign engineer.' }),
  })

  const createTempMut = useMutation({
    mutationFn: () =>
      siteAssetApi.createTempSite({
        ...newTemp,
        estimated_cost_to_serve_inr: Number(newTemp.estimated_cost_to_serve_inr) || 2500,
      }),
    onSuccess: (ts) => {
      setFeedback({ type: 'ok', text: `Zero-Wait Temp Site ${ts.temp_site_code} opened for immediate dispatch.` })
      setShowCreateTemp(false)
      queryClient.invalidateQueries({ queryKey: ['temp-sites-list'] })
    },
    onError: (e: any) => setFeedback({ type: 'err', text: e?.message || 'Failed to open Temp Site.' }),
  })

  const convertTempMut = useMutation({
    mutationFn: () =>
      siteAssetApi.convertTempSite(convertTempId!, {
        customer_id: Number(convertCustId || customers[0]?.id),
        coverage_type: convertCoverageType,
        po_number: convertPoNumber,
      }),
    onSuccess: (res) => {
      setFeedback({ type: 'ok', text: `Temp site converted cleanly to permanent Site #${res.converted_site_id}.` })
      setConvertTempId(null)
      queryClient.invalidateQueries({ queryKey: ['temp-sites-list'] })
      queryClient.invalidateQueries({ queryKey: ['sites-list'] })
    },
    onError: (e: any) => setFeedback({ type: 'err', text: e?.message || 'Conversion failed.' }),
  })

  const closeTempMut = useMutation({
    mutationFn: () =>
      siteAssetApi.closeTempSite(closeTempId!, {
        closure_reason_code: closeReason,
        dues_collected_inr: Number(closeDues) || 0,
        closure_notes: closeNotes,
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Temp site closed with documented commercial outcome.' })
      setCloseTempId(null)
      queryClient.invalidateQueries({ queryKey: ['temp-sites-list'] })
    },
    onError: (e: any) => setFeedback({ type: 'err', text: e?.message || 'Closure failed.' }),
  })

  const bulkImportMut = useMutation({
    mutationFn: () => {
      const lines = csvText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      if (lines.length < 2) throw new Error('Provide CSV header + at least 1 data row.')
      const headers = lines[0].split(',').map((h) => h.trim())
      const rows = lines.slice(1).map((line) => {
        const vals = line.split(',')
        const obj: Record<string, string> = {}
        headers.forEach((h, i) => {
          obj[h] = (vals[i] ?? '').trim()
        })
        return obj
      })
      return siteAssetApi.bulkImport(rows, 'manual_csv_import.csv', atomicRollback)
    },
    onSuccess: (res) => {
      setFeedback({
        type: res.failed_rows > 0 ? 'err' : 'ok',
        text: `Batch #${res.batch_id} [${res.status}]: ${res.inserted_rows} inserted, ${res.failed_rows} errors.`,
      })
      queryClient.invalidateQueries({ queryKey: ['sites-list'] })
    },
    onError: (e: any) => setFeedback({ type: 'err', text: e?.message || 'Bulk import failed.' }),
  })

  const downloadCsvTemplate = () => {
    const content =
      'customer_id,site_code,site_name,vertical,coverage_type,pincode,serial_number,product_name,coverage_start,coverage_end\n1,SOL-MUM-202,Mumbai Data Annex,Banking,AMC,400001,AVO-SN-8801,AVO Online 10KVA UPS,2026-12-01,2027-11-30\n'
    const filename = 'avo_sites_amc_bulk_template.csv'
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)

    trackDownload({
      source_screen: '/sites',
      download_type: 'BULK_TEMPLATE',
      reference_code: 'MA-02_TEMPLATE',
      filename,
      file_format: 'CSV',
      row_or_byte_count: 1,
    })
  }

  const tsAnalytics = tempSitesQuery.data?.analytics

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <Badge variant="outline" className="font-mono text-[10px] bg-slate-100">
            Module 01 Foundation · MA-02..06 &amp; TS-01..04
          </Badge>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-1">
            Customer Sites, Multi-Asset Matrix &amp; Temp Site Engine
          </h1>
          <p className="text-xs text-slate-500">
            Dual-column In/Out-Warranty asset registry, geo-distance engineer mapping, bulk CSV validation &amp; zero-wait emergency dispatch.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setTab('temp')
              setShowCreateTemp(true)
            }}
            className="text-xs border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
          >
            <AlertTriangle className="w-3.5 h-3.5 mr-1.5" />
            + Emergency Temp Site (TS-01)
          </Button>
          <Button size="sm" onClick={() => setShowCreateSite(true)} className="text-xs">
            <Plus className="w-3.5 h-3.5 mr-1.5" />
            + Register Permanent Site
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-lg text-xs font-medium flex items-center justify-between border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button onClick={() => setFeedback(null)} className="ml-3">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {[
          { id: 'sites' as const, label: 'Permanent Sites & Asset Split (MA-03..06)', icon: Building2 },
          { id: 'temp' as const, label: 'Temp Sites & Ageing Clocks (TS-01..04)', icon: Clock },
          { id: 'bulk' as const, label: 'Bulk AMC / Warranty Importer (MA-02)', icon: FileSpreadsheet },
        ].map((t) => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id)
                setPage(1)
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                active
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          )
        })}
      </div>

      {/* TAB 1: PERMANENT SITES + DUAL-COLUMN DETAIL */}
      {tab === 'sites' && (
        <div className="space-y-4">
          <Card>
            <CardHeader className="py-3 px-4 bg-slate-50/70 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <Input
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value)
                      setPage(1)
                    }}
                    placeholder="SOL ID, Site Name, Customer, PIN..."
                    className="pl-8 h-8 text-xs bg-white"
                  />
                </div>
                <div className="w-40">
                  <Select
                    value={coverageFilter}
                    onChange={(e) => {
                      setCoverageFilter(e.target.value)
                      setPage(1)
                    }}
                    className="h-8 text-xs bg-white"
                    options={[
                      { value: 'ALL', label: 'All Coverage' },
                      { value: 'Warranty', label: 'Warranty' },
                      { value: 'AMC', label: 'AMC' },
                      { value: 'Rental', label: 'Rental Opex' },
                      { value: 'Non_Contract', label: 'Non-Contract' },
                    ]}
                  />
                </div>
              </div>
              <div className="text-xs text-slate-500">Click any site to inspect In/Out Warranty Split &amp; Engineer Radius</div>
            </CardHeader>

            <CardContent className="p-0">
              <Table tableKey="customer_sites_grid">
                <TableHeader>
                  <TableRow>
                    <TableHead>SOL / Site Code</TableHead>
                    <TableHead>Site &amp; Customer</TableHead>
                    <TableHead>Location / PIN</TableHead>
                    <TableHead>Coverage</TableHead>
                    <TableHead className="text-center">In-Warranty</TableHead>
                    <TableHead className="text-center">Out-Warranty</TableHead>
                    <TableHead className="text-right">Inspect</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(sitesQuery.data?.data || []).length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-slate-500">
                        No permanent customer sites registered yet. Click "+ Register Permanent Site" or use Bulk Importer.
                      </TableCell>
                    </TableRow>
                  ) : (
                    (sitesQuery.data?.data || []).map((s: CustomerSite) => (
                      <TableRow key={s.id} className={selectedSiteId === s.id ? 'bg-blue-50/50' : ''}>
                        <TableCell className="font-mono text-xs font-bold text-blue-700">{s.site_code}</TableCell>
                        <TableCell>
                          <div className="font-medium text-slate-900 text-xs">{s.site_name}</div>
                          <div className="text-[11px] text-slate-500">{s.customer_name} · {s.vertical}</div>
                        </TableCell>
                        <TableCell className="text-xs text-slate-600">
                          {[s.city_name, s.state_name, s.pincode].filter(Boolean).join(', ') || '-'}
                        </TableCell>
                        <TableCell>
                          <Badge variant={s.is_active ? 'success' : 'secondary'} className="text-[10px]">
                            {s.coverage_type} {s.is_active ? '' : '(Inactive)'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge variant="success" className="font-mono text-[11px]">{s.in_warranty_count || 0}</Badge>
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge variant={(s.out_warranty_count || 0) > 0 ? 'warning' : 'outline'} className="font-mono text-[11px]">
                            {s.out_warranty_count || 0}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setSelectedSiteId(s.id)}>
                            Matrix &amp; Engs
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
              <PaginationControls
                currentPage={sitesQuery.data?.pagination?.page || 1}
                totalPages={sitesQuery.data?.pagination?.total_pages || 1}
                totalItems={sitesQuery.data?.pagination?.total || 0}
                limit={sitesQuery.data?.pagination?.limit || limit}
                onPageChange={setPage}
                onLimitChange={(l) => {
                  setLimit(l)
                  setPage(1)
                }}
              />
            </CardContent>
          </Card>

          {/* Dual-Column Multi-Asset Split + Engineer Geo-Mapping Panel (MA-04, MA-06) */}
          {selectedSiteId !== null && siteDetailQuery.data && (
            <Card className="border-blue-200 shadow-sm">
              <CardHeader className="bg-slate-900 text-white py-3 px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-blue-500/20 text-blue-300">
                      {siteDetailQuery.data.site.site_code}
                    </span>
                    <CardTitle className="text-sm">{siteDetailQuery.data.site.site_name}</CardTitle>
                  </div>
                  <CardDescription className="text-xs text-slate-300 mt-0.5">
                    MA-04 Dual-Column Warranty Split &amp; MA-06 Engineer Distance Matrix
                  </CardDescription>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setShowAddAsset(true)} className="h-7 text-xs">
                    <Plus className="w-3 h-3 mr-1" /> Register Serial Asset
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setSelectedSiteId(null)} className="h-7 text-xs text-slate-300 hover:text-white">
                    Close
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="p-4 space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* LEFT COLUMN: IN-WARRANTY / AMC */}
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase text-emerald-900 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        In-Warranty &amp; Active AMC ({siteDetailQuery.data.in_warranty_assets.length})
                      </h4>
                      <span className="text-[10px] text-emerald-700">Zero-Billing Dispatch Eligible</span>
                    </div>
                    {siteDetailQuery.data.in_warranty_assets.length === 0 ? (
                      <div className="text-xs text-slate-500 py-4 text-center bg-white rounded-lg border border-dashed">
                        No active covered assets on this site.
                      </div>
                    ) : (
                      siteDetailQuery.data.in_warranty_assets.map((a) => (
                        <div key={a.id} className="bg-white rounded-lg border border-emerald-200 p-2.5 text-xs flex items-center justify-between gap-2">
                          <div>
                            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                              <Cpu className="w-3.5 h-3.5 text-emerald-600" />
                              {a.product_name}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              SN: {a.serial_number} · Valid till {a.amc_end || a.warranty_end || 'Active'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Badge variant="success" className="text-[10px]">{a.coverage_status}</Badge>
                            {a.pending_checker_status && (
                              <Badge variant="warning" className="text-[10px]">MA-05 Pending</Badge>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-6 px-2 text-[10px]"
                              onClick={() => {
                                setMcAssetTarget(a)
                                setMcNextStatus(a.coverage_status)
                                setMcNextEndDate(a.amc_end || a.warranty_end || '')
                              }}
                            >
                              MA-05 Edit
                            </Button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* RIGHT COLUMN: OUT-OF-WARRANTY */}
                  <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase text-amber-900 flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-amber-600" />
                        Out-of-Warranty / Chargeable ({siteDetailQuery.data.out_warranty_assets.length})
                      </h4>
                      <span className="text-[10px] text-amber-800">Rate Card / AMC Quote Required</span>
                    </div>
                    {siteDetailQuery.data.out_warranty_assets.length === 0 ? (
                      <div className="text-xs text-slate-500 py-4 text-center bg-white rounded-lg border border-dashed">
                        No out-of-warranty units on this site.
                      </div>
                    ) : (
                      siteDetailQuery.data.out_warranty_assets.map((a) => (
                        <div key={a.id} className="bg-white rounded-lg border border-amber-200 p-2.5 text-xs flex items-center justify-between gap-2">
                          <div>
                            <div className="font-semibold text-slate-900">{a.product_name}</div>
                            <div className="font-mono text-[11px] text-slate-500">
                              SN: {a.serial_number} · Visit Fee: {formatCurrency(a.rate_card_per_visit_inr)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Badge variant="warning" className="text-[10px]">CHARGEABLE</Badge>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-6 px-2 text-[10px]"
                              onClick={() => {
                                setMcAssetTarget(a)
                                setMcNextStatus('AMC_ACTIVE')
                                setMcNextEndDate(new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10))
                              }}
                            >
                              Propose AMC (MA-05)
                            </Button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Engineer Distance Matrix (MA-06) */}
                <div className="rounded-xl border border-slate-200 p-3.5 space-y-3 bg-slate-50/50">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase text-slate-800 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-blue-600" />
                      Assigned Field Engineers &amp; Haversine Distance (MA-06)
                    </h4>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="w-52">
                        <Select
                          value={assignEngId}
                          onChange={(e) => setAssignEngId(e.target.value)}
                          className="h-8 text-xs bg-white"
                          options={[
                            { value: '', label: 'Select Engineer...' },
                            ...engineers.map((e) => ({ value: String(e.id), label: `${e.name} (${e.role_type})` })),
                          ]}
                        />
                      </div>
                      <div className="w-32">
                        <Select
                          value={assignRoleTag}
                          onChange={(e) => setAssignRoleTag(e.target.value)}
                          className="h-8 text-xs bg-white"
                          options={[
                            { value: 'Primary', label: 'Primary Tech' },
                            { value: 'Backup', label: 'Backup Tech' },
                          ]}
                        />
                      </div>
                      <Button
                        size="sm"
                        disabled={!assignEngId || assignEngMut.isPending}
                        onClick={() => assignEngMut.mutate()}
                        className="h-8 text-xs"
                      >
                        <UserCheck className="w-3.5 h-3.5 mr-1" /> Map Engineer
                      </Button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {siteDetailQuery.data.engineer_mappings.map((m) => (
                      <div key={m.id} className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs flex items-center gap-2">
                        <Wrench className="w-3 h-3 text-blue-600" />
                        <span className="font-semibold text-slate-900">{m.engineer_name}</span>
                        <Badge variant="outline" className="text-[10px]">{m.role_tag}</Badge>
                        <span className="font-mono text-[11px] text-slate-500">{m.distance_km} km</span>
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* TAB 2: TEMP SITES & AGEING ENGINE (TS-01..04) */}
      {tab === 'temp' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-slate-500 uppercase">Open Temp Sites</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-slate-900">{tsAnalytics?.open_count || 0}</div>
                <p className="text-[11px] text-slate-500">{tsAnalytics?.total_count || 0} total lifetime</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-slate-500 uppercase">Conversion Yield</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-emerald-700">{tsAnalytics?.conversion_yield_pct || 0}%</div>
                <p className="text-[11px] text-slate-500">{tsAnalytics?.converted_count || 0} converted to permanent AMC</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-slate-500 uppercase">Ageing Escalations</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-rose-700">
                  {(tsAnalytics?.bucket_8_15 || 0) + (tsAnalytics?.bucket_16_plus || 0)}
                </div>
                <p className="text-[11px] text-slate-500">
                  8-15d: {tsAnalytics?.bucket_8_15 || 0} · 16+d Lock: {tsAnalytics?.bucket_16_plus || 0}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-slate-500 uppercase">Cost-to-Serve vs Recovered</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-bold text-slate-900">
                  {formatCurrency(tsAnalytics?.total_cost_to_serve || 0)}
                </div>
                <p className="text-[11px] text-emerald-700">
                  Dues Collected: {formatCurrency(tsAnalytics?.total_dues_collected || 0)}
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="py-3 px-4 bg-slate-50/70 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {['', '0-7d', '8-15d', '16+d'].map((b) => (
                  <Button
                    key={b || 'all'}
                    size="sm"
                    variant={bucketFilter === b ? 'default' : 'outline'}
                    className="h-7 text-xs"
                    onClick={() => {
                      setBucketFilter(b)
                      setPage(1)
                    }}
                  >
                    {b === '' ? 'All Ageing Windows' : `Age ${b}`}
                  </Button>
                ))}
              </div>
              <div className="relative w-60">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <Input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    setPage(1)
                  }}
                  placeholder="Temp code, customer, serial..."
                  className="pl-8 h-8 text-xs bg-white"
                />
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <Table tableKey="temp_sites_grid">
                <TableHeader>
                  <TableRow>
                    <TableHead>Temp Code</TableHead>
                    <TableHead>Customer &amp; Breakdown</TableHead>
                    <TableHead>Ageing Clock (TS-02)</TableHead>
                    <TableHead className="text-right">Cost-to-Serve</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Conversion / Closure (TS-03)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(tempSitesQuery.data?.data || []).map((ts) => (
                    <TableRow key={ts.id}>
                      <TableCell className="font-mono text-xs font-bold text-amber-800">{ts.temp_site_code}</TableCell>
                      <TableCell>
                        <div className="font-medium text-slate-900 text-xs">{ts.customer_name}</div>
                        <div className="text-[11px] text-slate-500">{ts.reported_issue}</div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={ts.elapsed_days >= 16 ? 'destructive' : ts.elapsed_days >= 8 ? 'warning' : 'success'}
                          className="text-[10px]"
                        >
                          {ts.elapsed_days}d · {ts.ageing_bucket}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs">
                        {formatCurrency(ts.estimated_cost_to_serve_inr)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={ts.status === 'OPEN' ? 'warning' : ts.status === 'CONVERTED_PERMANENT' ? 'success' : 'secondary'}>
                          {ts.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right space-x-1.5">
                        {ts.status === 'OPEN' && (
                          <>
                            <Button
                              size="sm"
                              className="h-7 text-xs bg-emerald-700 hover:bg-emerald-800"
                              onClick={() => {
                                setConvertTempId(ts.id)
                                setConvertCustId(customers[0] ? String(customers[0].id) : '')
                              }}
                            >
                              Convert Permanent
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs text-rose-700 border-rose-200"
                              onClick={() => setCloseTempId(ts.id)}
                            >
                              Close
                            </Button>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <PaginationControls
                currentPage={tempSitesQuery.data?.pagination?.page || 1}
                totalPages={tempSitesQuery.data?.pagination?.total_pages || 1}
                totalItems={tempSitesQuery.data?.pagination?.total || 0}
                limit={tempSitesQuery.data?.pagination?.limit || limit}
                onPageChange={setPage}
                onLimitChange={(l) => {
                  setLimit(l)
                  setPage(1)
                }}
              />
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: BULK IMPORTER (MA-02) */}
      {tab === 'bulk' && (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Bulk AMC &amp; Warranty Site Importer (MA-02)</CardTitle>
              <CardDescription>
                Validates 6-digit pincodes against pincode_masters, deduplicates asset serials, and supports atomic rollback.
              </CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={downloadCsvTemplate} className="text-xs">
              <Download className="w-3.5 h-3.5 mr-1.5" /> Download CSV Template
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={7}
              className="w-full rounded-lg border border-slate-300 font-mono text-xs p-3 bg-slate-50"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={atomicRollback}
                  onChange={(e) => setAtomicRollback(e.target.checked)}
                />
                Atomic Rollback on Any Validation Error
              </label>
              <Button size="sm" onClick={() => bulkImportMut.mutate()} disabled={bulkImportMut.isPending} className="text-xs">
                <Upload className="w-3.5 h-3.5 mr-1.5" /> Validate &amp; Execute Import
              </Button>
            </div>
            {bulkImportMut.data?.errors && bulkImportMut.data.errors.length > 0 && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-900 space-y-1">
                <div className="font-bold">Validation Error Report ({bulkImportMut.data.status}):</div>
                {bulkImportMut.data.errors.map((err, i) => (
                  <div key={i}>Row {err.row}: {err.error}</div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* MODAL: Full Legacy-Parity Permanent Site Registration (MA-03, MA-04, newsite1/newsite2) */}
      {showCreateSite && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 bg-slate-900 text-white shrink-0">
              <div>
                <h3 className="text-sm font-bold tracking-tight">
                  Register Permanent Customer Site &amp; Multi-Asset Equipment Profile (MA-03 / MA-04)
                </h3>
                <p className="text-[11px] text-slate-300">
                  Full commercial PO/DO context, inline multi-component warranty/AMC rates, buyback &amp; branch geo routing.
                </p>
              </div>
              <button onClick={() => setShowCreateSite(false)} className="text-slate-300 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-xs">
              {/* SECTION 1: COMMERCIAL, PO & DELIVERY DETAILS */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200 pb-1.5">
                  1. Commercial PO / DO, PM Schedule &amp; Buyer Details
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <Label>Purchase Order (PO #)</Label>
                    <Input value={newSite.po_number} onChange={(e) => setNewSite({ ...newSite, po_number: e.target.value })} placeholder="PO-2026-..." />
                  </div>
                  <div>
                    <Label>PO Date</Label>
                    <Input type="date" value={newSite.po_date} onChange={(e) => setNewSite({ ...newSite, po_date: e.target.value })} />
                  </div>
                  <div>
                    <Label>DO No. / Reference</Label>
                    <Input value={newSite.do_number} onChange={(e) => setNewSite({ ...newSite, do_number: e.target.value })} placeholder="DO / Ref ID" />
                  </div>
                  <div>
                    <Label>DO Date</Label>
                    <Input type="date" value={newSite.do_date} onChange={(e) => setNewSite({ ...newSite, do_date: e.target.value })} />
                  </div>

                  <div>
                    <Label>Site Mode</Label>
                    <Select
                      value={newSite.site_category}
                      onChange={(e) =>
                        setNewSite({
                          ...newSite,
                          site_category: e.target.value,
                          coverage_type: e.target.value === 'AMC' ? 'AMC' : 'Warranty',
                        })
                      }
                      options={[
                        { value: 'sales', label: 'Sales Site (Warranty)' },
                        { value: 'AMC', label: 'AMC PO Site' },
                      ]}
                    />
                  </div>
                  <div>
                    <Label>Delivery Type</Label>
                    <Select
                      value={newSite.delivery_mode}
                      onChange={(e) => setNewSite({ ...newSite, delivery_mode: e.target.value })}
                      options={[
                        { value: 'site_del', label: 'Site Delivery' },
                        { value: 'ware_del', label: 'Warehouse Delivery' },
                      ]}
                    />
                  </div>
                  <div>
                    <Label>Preventive Maintenance (PM)</Label>
                    <Select
                      value={newSite.pm_interval_months}
                      onChange={(e) => setNewSite({ ...newSite, pm_interval_months: e.target.value })}
                      options={[
                        { value: '3', label: 'Every 3 Months' },
                        { value: '6', label: 'Every 6 Months' },
                        { value: '12', label: 'Once in a Year (12m)' },
                        { value: '0', label: 'Not Required' },
                      ]}
                    />
                  </div>
                  <div>
                    <Label>No. of Sites in PO</Label>
                    <Input type="number" min={1} value={newSite.sites_batch_count} onChange={(e) => setNewSite({ ...newSite, sites_batch_count: e.target.value })} />
                  </div>

                  <div className="lg:col-span-2">
                    <Label>Customer / Vertical Client *</Label>
                    <Select
                      value={newSite.customer_id}
                      onChange={(e) => {
                        const c = metaCustomers.find((x: any) => String(x.id) === e.target.value)
                        setNewSite({
                          ...newSite,
                          customer_id: e.target.value,
                          buyer_address: newSite.buyer_address || (c?.address || ''),
                          buyer_gstin: newSite.buyer_gstin || (c?.tax_number || ''),
                          pincode: newSite.pincode || (c?.pincode || ''),
                        })
                      }}
                      options={[
                        { value: '', label: 'Select Customer Account...' },
                        ...metaCustomers.map((c: any) => ({ value: String(c.id), label: `${c.company || c.name} (#${c.id})` })),
                      ]}
                    />
                  </div>
                  <div>
                    <Label>Vertical</Label>
                    <Select
                      value={newSite.vertical}
                      onChange={(e) => setNewSite({ ...newSite, vertical: e.target.value })}
                      options={[
                        { value: 'Banking', label: 'Banking / ATM' },
                        { value: 'Healthcare', label: 'Healthcare' },
                        { value: 'PSU', label: 'PSU / Govt' },
                        { value: 'Industrial', label: 'Industrial / Mfg' },
                        { value: 'Solar', label: 'Solar EPC' },
                        { value: 'Enterprise', label: 'Enterprise IT' },
                      ]}
                    />
                  </div>
                  <div>
                    <Label>Sales Person</Label>
                    <Select
                      value={newSite.salesperson_name}
                      onChange={(e) => setNewSite({ ...newSite, salesperson_name: e.target.value })}
                      options={[
                        { value: '', label: 'Select Salesperson...' },
                        ...salespersons.map((u) => ({ value: u.name, label: `${u.name} (${u.role_type})` })),
                      ]}
                    />
                  </div>

                  <div className="lg:col-span-3">
                    <Label>Buyer Name &amp; Billing Address</Label>
                    <Input value={newSite.buyer_address} onChange={(e) => setNewSite({ ...newSite, buyer_address: e.target.value })} placeholder="Full registered billing entity & address" />
                  </div>
                  <div>
                    <Label>Buyer GSTIN</Label>
                    <Input value={newSite.buyer_gstin} onChange={(e) => setNewSite({ ...newSite, buyer_gstin: e.target.value.toUpperCase() })} placeholder="27AABCA..." />
                  </div>
                </div>
              </div>

              {/* SECTION 2: INLINE MULTI-COMPONENT EQUIPMENT & BUYBACK TABLE */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                    2. Site Equipment Components (UPS, Battery, Isolation, Stabilizer, AVR) &amp; Buyback
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() =>
                      setSiteAssetRows((rows) => [
                        ...rows,
                        {
                          category_id: '2',
                          asset_category: 'Battery',
                          model_spec_id: '',
                          product_name: '',
                          quantity: '1',
                          warranty_months: '12',
                          warranty_start: newSite.coverage_start || new Date().toISOString().slice(0, 10),
                          warranty_end: '',
                          unit_rate_inr: '0',
                          buyback_rate_inr: '0',
                          serial_number: '',
                        },
                      ])
                    }
                  >
                    <Plus className="w-3 h-3 mr-1" /> Add Component Row
                  </Button>
                </div>

                <div className="space-y-2.5">
                  {siteAssetRows.map((row, idx) => {
                    const filteredSpecs = assetSpecs.filter(
                      (sp) => !row.category_id || String(sp.category_id) === String(row.category_id)
                    )
                    return (
                      <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="md:col-span-2 min-w-0">
                          <Label className="text-[10px]">Component</Label>
                          <Select
                            value={row.category_id}
                            onChange={(e) => {
                              const cat = assetCategories.find((c) => String(c.id) === e.target.value)
                              setSiteAssetRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        category_id: e.target.value,
                                        asset_category: cat?.name || r.asset_category,
                                        model_spec_id: '',
                                        product_name: '',
                                      }
                                    : r
                                )
                              )
                            }}
                            options={assetCategories.map((c) => ({ value: String(c.id), label: c.name }))}
                          />
                        </div>
                        <div className="md:col-span-3 min-w-0">
                          <Label className="text-[10px]">Model / Capacity ({filteredSpecs.length})</Label>
                          <Select
                            value={row.model_spec_id}
                            onChange={(e) => {
                              const sp = filteredSpecs.find((s) => String(s.id) === e.target.value)
                              setSiteAssetRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        model_spec_id: e.target.value,
                                        product_name: sp ? `${row.asset_category} — ${sp.name}` : r.product_name,
                                        unit_rate_inr: sp?.price ? String(sp.price) : r.unit_rate_inr,
                                      }
                                    : r
                                )
                              )
                            }}
                            options={[
                              { value: '', label: 'Select Model Spec...' },
                              ...filteredSpecs.map((s) => ({ value: String(s.id), label: s.name })),
                            ]}
                          />
                        </div>
                        <div className="md:col-span-2 min-w-0">
                          <Label className="text-[10px]">Serial # (Auto if blank)</Label>
                          <Input
                            value={row.serial_number}
                            onChange={(e) =>
                              setSiteAssetRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, serial_number: e.target.value } : r))
                              )
                            }
                            placeholder="SN-..."
                          />
                        </div>
                        <div className="md:col-span-1 min-w-0">
                          <Label className="text-[10px]">Qty</Label>
                          <Input
                            type="number"
                            min={1}
                            value={row.quantity}
                            onChange={(e) =>
                              setSiteAssetRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r))
                              )
                            }
                          />
                        </div>
                        <div className="md:col-span-2 min-w-0">
                          <Label className="text-[10px]">Warranty / Term</Label>
                          <Select
                            value={row.warranty_months}
                            onChange={(e) =>
                              setSiteAssetRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, warranty_months: e.target.value } : r))
                              )
                            }
                            options={[
                              { value: '12', label: '1 Year (12m)' },
                              { value: '24', label: '2 Years (24m)' },
                              { value: '36', label: '3 Years (36m)' },
                              { value: '48', label: '4 Years (48m)' },
                              { value: '60', label: '5 Years (60m)' },
                            ]}
                          />
                        </div>
                        <div className="md:col-span-1 min-w-0">
                          <Label className="text-[10px]">Rate (₹)</Label>
                          <Input
                            type="number"
                            value={row.unit_rate_inr}
                            onChange={(e) =>
                              setSiteAssetRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, unit_rate_inr: e.target.value } : r))
                              )
                            }
                          />
                        </div>
                        <div className="md:col-span-1 flex justify-end">
                          {siteAssetRows.length > 1 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-9 text-rose-600 border-rose-200"
                              onClick={() => setSiteAssetRows((prev) => prev.filter((_, i) => i !== idx))}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-2">
                  <div className="md:col-span-2">
                    <Label>Others / Accessories Description</Label>
                    <Input value={newSite.others_description} onChange={(e) => setNewSite({ ...newSite, others_description: e.target.value })} placeholder="Racks, DC cables, extra accessories..." />
                  </div>
                  <div>
                    <Label>Others Rate (INR)</Label>
                    <Input type="number" value={newSite.others_rate} onChange={(e) => setNewSite({ ...newSite, others_rate: e.target.value })} />
                  </div>
                  <div className="flex items-end pb-2">
                    <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newSite.has_buyback}
                        onChange={(e) => setNewSite({ ...newSite, has_buyback: e.target.checked })}
                      />
                      Includes Old Battery/UPS Buyback
                    </label>
                  </div>
                  {newSite.has_buyback && (
                    <>
                      <div className="md:col-span-3">
                        <Label>Buyback Details</Label>
                        <Input value={newSite.buyback_details} onChange={(e) => setNewSite({ ...newSite, buyback_details: e.target.value })} placeholder="Old battery count, AH rating, model..." />
                      </div>
                      <div>
                        <Label>Total Buyback Amount (INR)</Label>
                        <Input type="number" value={newSite.buyback_amount_inr} onChange={(e) => setNewSite({ ...newSite, buyback_amount_inr: e.target.value })} />
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* SECTION 3: END-USER SITE, BRANCH/GEO & SPOC CONTACT */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200 pb-1.5">
                  3. End-User Site / SOL ID, Branch Geo &amp; SPOC Contact
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <Label>Site / SOL / ATM ID *</Label>
                    <div className="flex gap-1.5">
                      <Input
                        value={newSite.site_code}
                        onChange={(e) => setNewSite({ ...newSite, site_code: e.target.value })}
                        placeholder="SOL-BOM-001"
                      />
                      <Button type="button" size="sm" variant="outline" onClick={handleAtmLookup} disabled={atmLookupLoading} className="h-9 px-2.5 text-xs shrink-0">
                        {atmLookupLoading ? '...' : 'GET'}
                      </Button>
                    </div>
                  </div>
                  <div>
                    <Label>End User / Bank Name *</Label>
                    <Input
                      value={newSite.bank_end_user}
                      onChange={(e) =>
                        setNewSite({
                          ...newSite,
                          bank_end_user: e.target.value,
                          site_name: newSite.site_name || e.target.value,
                        })
                      }
                      placeholder="HDFC / SBI / Plant Name"
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <Label>Site Display Name *</Label>
                    <Input value={newSite.site_name} onChange={(e) => setNewSite({ ...newSite, site_name: e.target.value })} placeholder="Fort Branch UPS Server Room" />
                  </div>

                  <div>
                    <Label>Pincode (Auto-Geo {pinLookupLoading ? '...' : ''})</Label>
                    <Input
                      value={newSite.pincode}
                      onChange={(e) => {
                        const val = e.target.value
                        setNewSite({ ...newSite, pincode: val })
                        if (val.length === 6) void handlePincodeAutoGeo(val, 'site')
                      }}
                      placeholder="400001"
                    />
                  </div>
                  <div>
                    <Label>Area / Landmark</Label>
                    <Input value={newSite.area_landmark} onChange={(e) => setNewSite({ ...newSite, area_landmark: e.target.value })} />
                  </div>
                  <div>
                    <Label>AVO Branch</Label>
                    <Select
                      value={newSite.branch_id}
                      onChange={(e) => {
                        const br = avoBranches.find((b) => String(b.id) === e.target.value)
                        setNewSite({ ...newSite, branch_id: e.target.value, branch_name: br?.name || '' })
                      }}
                      options={[
                        { value: '', label: 'Select AVO Branch...' },
                        ...avoBranches.map((b) => ({ value: String(b.id), label: b.name })),
                      ]}
                    />
                  </div>
                  <div>
                    <Label>State</Label>
                    <Select
                      value={newSite.state_name}
                      onChange={(e) => setNewSite({ ...newSite, state_name: e.target.value, city_name: '' })}
                      options={[
                        { value: '', label: 'Select State...' },
                        ...(allStates.length ? allStates : erpStates)
                          .filter((st: any) => !newSite.branch_id || !st.branch_id || String(st.branch_id) === String(newSite.branch_id))
                          .map((st: any) => ({ value: st.name, label: st.name })),
                      ]}
                    />
                  </div>
                  <div>
                    <Label>City</Label>
                    <Select
                      value={newSite.city_name}
                      disabled={!newSite.state_name}
                      onChange={(e) => setNewSite({ ...newSite, city_name: e.target.value })}
                      options={[
                        { value: '', label: newSite.state_name ? 'Select City...' : 'Select State First...' },
                        ...(newSite.city_name && !siteCities.some((c) => c.name.toLowerCase() === newSite.city_name.toLowerCase())
                          ? [{ value: newSite.city_name, label: newSite.city_name }]
                          : []),
                        ...siteCities.map((c) => ({ value: c.name, label: c.name })),
                      ]}
                    />
                  </div>
                  <div className="lg:col-span-3">
                    <Label>Full Site Installation Address</Label>
                    <Input value={newSite.address} onChange={(e) => setNewSite({ ...newSite, address: e.target.value })} placeholder="Door No, Floor, Building, Road..." />
                  </div>

                  <div>
                    <Label>Contact Person (SPOC)</Label>
                    <Input value={newSite.spoc_name} onChange={(e) => setNewSite({ ...newSite, spoc_name: e.target.value })} />
                  </div>
                  <div>
                    <Label>Contact Mobile (10-digit)</Label>
                    <Input value={newSite.spoc_phone} onChange={(e) => setNewSite({ ...newSite, spoc_phone: e.target.value })} maxLength={15} />
                  </div>
                  <div>
                    <Label>SPOC Email</Label>
                    <Input type="email" value={newSite.spoc_email} onChange={(e) => setNewSite({ ...newSite, spoc_email: e.target.value })} />
                  </div>
                  <div>
                    <Label>Coverage Start Date</Label>
                    <Input type="date" value={newSite.coverage_start} onChange={(e) => setNewSite({ ...newSite, coverage_start: e.target.value })} />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 px-5 py-3 bg-slate-50 border-t border-slate-200 shrink-0">
              <Button variant="outline" size="sm" onClick={() => setShowCreateSite(false)}>Cancel</Button>
              <Button size="sm" onClick={() => createSiteMut.mutate()} disabled={createSiteMut.isPending}>
                <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" /> Save Permanent Site &amp; Assets
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Add Asset */}
      {showAddAsset && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-sm font-bold">Register Serialized Asset (MA-04)</h3>
              <button onClick={() => setShowAddAsset(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <Label>Catalog Product (Optional)</Label>
                <Select
                  value={newAsset.product_id}
                  onChange={(e) => {
                    const p = products.find((x) => String(x.id) === e.target.value)
                    setNewAsset({ ...newAsset, product_id: e.target.value, product_name: p?.name || newAsset.product_name })
                  }}
                  options={[
                    { value: '', label: 'Select Catalog SKU or Type Manually...' },
                    ...products.map((p) => ({ value: String(p.id), label: `${p.sku} — ${p.name}` })),
                  ]}
                />
              </div>
              <div>
                <Label>Product Name *</Label>
                <Input value={newAsset.product_name} onChange={(e) => setNewAsset({ ...newAsset, product_name: e.target.value })} />
              </div>
              <div>
                <Label>Serial Number *</Label>
                <Input value={newAsset.serial_number} onChange={(e) => setNewAsset({ ...newAsset, serial_number: e.target.value })} />
              </div>
              <div>
                <Label>Coverage Matrix Column</Label>
                <Select
                  value={newAsset.coverage_status}
                  onChange={(e) => setNewAsset({ ...newAsset, coverage_status: e.target.value })}
                  options={[
                    { value: 'IN_WARRANTY', label: 'In-Warranty (Left Col)' },
                    { value: 'AMC_ACTIVE', label: 'AMC Active (Left Col)' },
                    { value: 'OUT_OF_WARRANTY', label: 'Out-of-Warranty (Right Col)' },
                  ]}
                />
              </div>
              <div>
                <Label>Expiry Date</Label>
                <Input
                  type="date"
                  value={newAsset.coverage_status === 'AMC_ACTIVE' ? newAsset.amc_end : newAsset.warranty_end}
                  onChange={(e) =>
                    setNewAsset({
                      ...newAsset,
                      amc_end: newAsset.coverage_status === 'AMC_ACTIVE' ? e.target.value : newAsset.amc_end,
                      warranty_end: newAsset.coverage_status !== 'AMC_ACTIVE' ? e.target.value : newAsset.warranty_end,
                    })
                  }
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="outline" size="sm" onClick={() => setShowAddAsset(false)}>Cancel</Button>
              <Button size="sm" onClick={() => addAssetMut.mutate()} disabled={addAssetMut.isPending}>Save Asset</Button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: MA-05 Maker-Checker Warranty Edit */}
      {mcAssetTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-sm font-bold">MA-05 Maker-Checker Coverage Proposal</h3>
              <button onClick={() => setMcAssetTarget(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3 text-xs">
              <div className="p-2.5 rounded bg-slate-50 border text-[11px]">
                Serial: <strong>{mcAssetTarget.serial_number}</strong> · Current: <strong>{mcAssetTarget.coverage_status}</strong>
              </div>
              <div>
                <Label>Proposed Coverage Status</Label>
                <Select
                  value={mcNextStatus}
                  onChange={(e) => setMcNextStatus(e.target.value)}
                  options={[
                    { value: 'IN_WARRANTY', label: 'IN_WARRANTY' },
                    { value: 'AMC_ACTIVE', label: 'AMC_ACTIVE' },
                    { value: 'OUT_OF_WARRANTY', label: 'OUT_OF_WARRANTY' },
                  ]}
                />
              </div>
              <div>
                <Label>New AMC / Warranty End Date</Label>
                <Input type="date" value={mcNextEndDate} onChange={(e) => setMcNextEndDate(e.target.value)} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="outline" size="sm" onClick={() => setMcAssetTarget(null)}>Cancel</Button>
              <Button size="sm" onClick={() => mcWarrantyMut.mutate()} disabled={mcWarrantyMut.isPending}>
                Submit to SS3 Checker Inbox
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Full Legacy-Parity Emergency Temp Site Registration (TS-01, newtempsite.php) */}
      {showCreateTemp && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 bg-amber-900 text-white shrink-0">
              <div>
                <h3 className="text-sm font-bold">Open Emergency Temp Site Alert (TS-01)</h3>
                <p className="text-[11px] text-amber-200">Zero-wait breakdown dispatch with 0-7d / 8-15d / 16+d revenue conversion clock.</p>
              </div>
              <button onClick={() => setShowCreateTemp(false)} className="text-amber-200 hover:text-white"><X className="w-4 h-4" /></button>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div className="lg:col-span-2">
                <Label>Subject / Alert Headline *</Label>
                <Input value={newTemp.subject} onChange={(e) => setNewTemp({ ...newTemp, subject: e.target.value })} placeholder="Urgent UPS failure at branch..." />
              </div>
              <div>
                <Label>Type of Site Classification</Label>
                <Select
                  value={newTemp.site_classification}
                  onChange={(e) => setNewTemp({ ...newTemp, site_classification: e.target.value })}
                  options={[
                    { value: 'goodwill', label: 'Goodwill Basis' },
                    { value: 'addon', label: 'Addon AMC' },
                    { value: 'pcb', label: 'Chargeable' },
                    { value: 'warr', label: 'Warranty Not Found' },
                  ]}
                />
              </div>

              <div>
                <Label>Customer / Account Name *</Label>
                <Input value={newTemp.customer_name} onChange={(e) => setNewTemp({ ...newTemp, customer_name: e.target.value })} />
              </div>
              <div>
                <Label>End User / Bank Name</Label>
                <Input value={newTemp.bank_end_user} onChange={(e) => setNewTemp({ ...newTemp, bank_end_user: e.target.value })} />
              </div>
              <div>
                <Label>Site / ATM ID &amp; PO No.</Label>
                <div className="grid grid-cols-2 gap-1.5">
                  <Input value={newTemp.atm_site_id} onChange={(e) => setNewTemp({ ...newTemp, atm_site_id: e.target.value })} placeholder="ATM / SOL ID" />
                  <Input value={newTemp.po_number} onChange={(e) => setNewTemp({ ...newTemp, po_number: e.target.value })} placeholder="PO #" />
                </div>
              </div>

              <div>
                <Label>Type of Call</Label>
                <Select
                  value={newTemp.call_type}
                  onChange={(e) => setNewTemp({ ...newTemp, call_type: e.target.value })}
                  options={[
                    { value: 'service', label: 'Service Call' },
                    { value: 'pm', label: 'PM Call' },
                    { value: 'dere', label: 'De-Re Installation' },
                  ]}
                />
              </div>
              <div>
                <Label>Problem Preset</Label>
                <Select
                  value={newTemp.problem_category}
                  onChange={(e) =>
                    setNewTemp({
                      ...newTemp,
                      problem_category: e.target.value,
                      reported_issue: e.target.value !== 'Others' ? e.target.value : newTemp.reported_issue,
                    })
                  }
                  options={[
                    { value: 'UPS Down', label: 'UPS Down' },
                    { value: 'Re-De Install', label: 'Re-De Installation' },
                    { value: 'UPS Backup issue', label: 'UPS Backup issue' },
                    { value: 'UPS Beep Sound', label: 'UPS Beep Sound' },
                    { value: 'Servo Issue', label: 'Servo Issue' },
                    { value: 'IT Not Working', label: 'IT Not Working' },
                    { value: 'UPS Output abnormal', label: 'UPS Output abnormal' },
                    { value: 'Solar Issue', label: 'Solar Issue' },
                    { value: 'Others', label: 'Others' },
                  ]}
                />
              </div>
              <div>
                <Label>Est. Cost-to-Serve (INR)</Label>
                <Input type="number" value={newTemp.estimated_cost_to_serve_inr} onChange={(e) => setNewTemp({ ...newTemp, estimated_cost_to_serve_inr: e.target.value })} />
              </div>

              <div className="lg:col-span-3">
                <Label>Reported Issue Details *</Label>
                <Input value={newTemp.reported_issue} onChange={(e) => setNewTemp({ ...newTemp, reported_issue: e.target.value })} />
              </div>

              <div>
                <Label>Pincode (Auto-Geo)</Label>
                <Input
                  value={newTemp.pincode}
                  onChange={(e) => {
                    const v = e.target.value
                    setNewTemp({ ...newTemp, pincode: v })
                    if (v.length === 6) void handlePincodeAutoGeo(v, 'temp')
                  }}
                />
              </div>
              <div>
                <Label>AVO Branch</Label>
                <Select
                  value={newTemp.branch_id}
                  onChange={(e) => {
                    const br = avoBranches.find((b) => String(b.id) === e.target.value)
                    setNewTemp({ ...newTemp, branch_id: e.target.value, branch_name: br?.name || newTemp.branch_name })
                  }}
                  options={[
                    { value: '', label: 'Select Branch...' },
                    ...avoBranches.map((b) => ({ value: String(b.id), label: b.name })),
                  ]}
                />
              </div>
              <div>
                <Label>State</Label>
                <Select
                  value={newTemp.state_name}
                  onChange={(e) => setNewTemp({ ...newTemp, state_name: e.target.value, city_name: '' })}
                  options={[
                    { value: '', label: 'Select State...' },
                    ...(allStates.length ? allStates : erpStates)
                      .filter((st: any) => !newTemp.branch_id || !st.branch_id || String(st.branch_id) === String(newTemp.branch_id))
                      .map((st: any) => ({ value: st.name, label: st.name })),
                  ]}
                />
              </div>
              <div>
                <Label>City</Label>
                <Select
                  value={newTemp.city_name}
                  disabled={!newTemp.state_name}
                  onChange={(e) => setNewTemp({ ...newTemp, city_name: e.target.value })}
                  options={[
                    { value: '', label: newTemp.state_name ? 'Select City...' : 'Select State First...' },
                    ...(newTemp.city_name && !tempCities.some((c) => c.name.toLowerCase() === newTemp.city_name.toLowerCase())
                      ? [{ value: newTemp.city_name, label: newTemp.city_name }]
                      : []),
                    ...tempCities.map((c) => ({ value: c.name, label: c.name })),
                  ]}
                />
              </div>
              <div>
                <Label>Area / Landmark</Label>
                <Input value={newTemp.area_landmark} onChange={(e) => setNewTemp({ ...newTemp, area_landmark: e.target.value })} />
              </div>

              <div className="lg:col-span-2">
                <Label>Site Address</Label>
                <Input value={newTemp.address} onChange={(e) => setNewTemp({ ...newTemp, address: e.target.value })} />
              </div>
              <div>
                <Label>Model / Serial</Label>
                <div className="grid grid-cols-2 gap-1.5">
                  <Input value={newTemp.reported_asset_model} onChange={(e) => setNewTemp({ ...newTemp, reported_asset_model: e.target.value })} placeholder="Model" />
                  <Input value={newTemp.reported_serial} onChange={(e) => setNewTemp({ ...newTemp, reported_serial: e.target.value })} placeholder="Serial #" />
                </div>
              </div>

              <div>
                <Label>Contact Person</Label>
                <Input value={newTemp.contact_person} onChange={(e) => setNewTemp({ ...newTemp, contact_person: e.target.value })} />
              </div>
              <div>
                <Label>Contact Phone</Label>
                <Input value={newTemp.contact_phone} onChange={(e) => setNewTemp({ ...newTemp, contact_phone: e.target.value })} />
              </div>
              <div>
                <Label>Contact Email</Label>
                <Input type="email" value={newTemp.contact_email} onChange={(e) => setNewTemp({ ...newTemp, contact_email: e.target.value })} />
              </div>

              <div>
                <Label>WhatsApp Numbers (comma-separated)</Label>
                <Input value={newTemp.whatsapp_numbers} onChange={(e) => setNewTemp({ ...newTemp, whatsapp_numbers: e.target.value })} placeholder="98..., 99..." />
              </div>
              <div>
                <Label>CC Emails</Label>
                <Input value={newTemp.cc_emails} onChange={(e) => setNewTemp({ ...newTemp, cc_emails: e.target.value })} />
              </div>
              <div>
                <Label>Approved By *</Label>
                <Input value={newTemp.approved_by} onChange={(e) => setNewTemp({ ...newTemp, approved_by: e.target.value })} placeholder="Manager / Coordinator name" />
              </div>
              <div className="lg:col-span-3">
                <Label>Reason for Temporary Call *</Label>
                <Input value={newTemp.temp_reason} onChange={(e) => setNewTemp({ ...newTemp, temp_reason: e.target.value })} placeholder="Commercial justification for non-contracted breakdown dispatch" />
              </div>
            </div>

            <div className="flex justify-end gap-2 px-5 py-3 bg-slate-50 border-t border-slate-200 shrink-0">
              <Button variant="outline" size="sm" onClick={() => setShowCreateTemp(false)}>Cancel</Button>
              <Button size="sm" onClick={() => createTempMut.mutate()} disabled={createTempMut.isPending}>
                Unblock Work &amp; Start Clock
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Convert Temp Site */}
      {convertTempId !== null && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-sm font-bold">Convert Temp Site to Permanent (TS-03)</h3>
              <button onClick={() => setConvertTempId(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <Label>Link to Master Customer *</Label>
                <Select
                  value={convertCustId || (customers[0] ? String(customers[0].id) : '')}
                  onChange={(e) => setConvertCustId(e.target.value)}
                  options={customers.map((c) => ({ value: String(c.id), label: c.company || c.name }))}
                />
              </div>
              <div>
                <Label>Contract Plan</Label>
                <Select
                  value={convertCoverageType}
                  onChange={(e) => setConvertCoverageType(e.target.value)}
                  options={[
                    { value: 'AMC', label: 'AMC Contract' },
                    { value: 'Warranty', label: 'Standard Warranty' },
                  ]}
                />
              </div>
              <div>
                <Label>Signed PO / Contract Ref</Label>
                <Input value={convertPoNumber} onChange={(e) => setConvertPoNumber(e.target.value)} placeholder="PO-AMC-2026" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="outline" size="sm" onClick={() => setConvertTempId(null)}>Cancel</Button>
              <Button size="sm" onClick={() => convertTempMut.mutate()} disabled={convertTempMut.isPending}>Convert Site</Button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Close Temp Site */}
      {closeTempId !== null && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-sm font-bold">Close Temp Site with Reason (TS-03)</h3>
              <button onClick={() => setCloseTempId(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <Label>Closure Reason *</Label>
                <Select
                  value={closeReason}
                  onChange={(e) => setCloseReason(e.target.value)}
                  options={[
                    { value: 'COMPETITOR_AWARDED', label: 'Customer Selected Competitor' },
                    { value: 'ONE_OFF_BILLED', label: 'One-Off Chargeable Visit Settled' },
                    { value: 'DUPLICATE_TEMP', label: 'Duplicate Registration' },
                  ]}
                />
              </div>
              <div>
                <Label>Dues Collected (INR)</Label>
                <Input type="number" value={closeDues} onChange={(e) => setCloseDues(e.target.value)} />
              </div>
              <div>
                <Label>Closure Notes</Label>
                <Input value={closeNotes} onChange={(e) => setCloseNotes(e.target.value)} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button variant="outline" size="sm" onClick={() => setCloseTempId(null)}>Cancel</Button>
              <Button size="sm" onClick={() => closeTempMut.mutate()} disabled={closeTempMut.isPending}>Close Temp Site</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
