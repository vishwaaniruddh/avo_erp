import { useState, useMemo, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Search,
  Edit2,
  Trash2,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Shield,
  ExternalLink,
  CheckCircle,
  CheckCircle2,
  AlertTriangle,
  Eye,
  Hash,
  XCircle,
  Truck,
} from 'lucide-react'
import { mastersApi } from '@/api/services'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import type {
  CityMaster,
  CountryMaster,
  PaginatedMasterResponse,
  PincodeLookupResult,
  PincodeMaster,
  PostalDivisionMaster,
  PostOfficeMaster,
  StateMaster,
  ZoneMaster,
} from '@/types'

export type GeoEntityType = 'divisions' | 'pincodes' | 'post-offices'

interface GeoPostalCrudPanelProps {
  entity: GeoEntityType
  countries: CountryMaster[]
  states: StateMaster[]
  cities: CityMaster[]
  zones: ZoneMaster[]
  createSignal: number
  initialSearch?: string
  onFeedback: (fb: { type: 'success' | 'error'; message: string } | null) => void
  onViewOfficesForPin?: (pincode: string) => void
}

const ENTITY_LABEL: Record<GeoEntityType, string> = {
  divisions: 'Postal Division',
  pincodes: 'Pincode',
  'post-offices': 'Post Office',
}

export function GeoPostalCrudPanel({
  entity,
  countries,
  states,
  cities,
  zones,
  createSignal,
  initialSearch = '',
  onFeedback,
}: GeoPostalCrudPanelProps) {
  const queryClient = useQueryClient()
  const singularLabel = ENTITY_LABEL[entity]

  const [prevEntity, setPrevEntity] = useState<GeoEntityType>(entity)
  const [prevInitialSearch, setPrevInitialSearch] = useState(initialSearch)
  const [searchInput, setSearchInput] = useState(initialSearch)
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch)
  const [page, setPage] = useState(1)
  const [stateFilter, setStateFilter] = useState('ALL')
  const [zoneFilter, setZoneFilter] = useState('ALL')
  const [circleFilter, setCircleFilter] = useState('ALL')
  const [officeTypeFilter, setOfficeTypeFilter] = useState('ALL')
  const [deliveryFilter, setDeliveryFilter] = useState('ALL')
  const [geoFilter, setGeoFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')

  if (prevEntity !== entity || prevInitialSearch !== initialSearch) {
    setPrevEntity(entity)
    setPrevInitialSearch(initialSearch)
    setSearchInput(initialSearch)
    setDebouncedSearch(initialSearch)
    setPage(1)
    setStateFilter('ALL')
    setZoneFilter('ALL')
    setCircleFilter('ALL')
    setOfficeTypeFilter('ALL')
    setDeliveryFilter('ALL')
    setGeoFilter('ALL')
    setStatusFilter('ALL')
  }

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput)
      setPage(1)
    }, 260)
    return () => clearTimeout(t)
  }, [searchInput])

  // Dialog & modal states
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)
  const [deletingItem, setDeletingItem] = useState<any | null>(null)
  const [editingItem, setEditingItem] = useState<any | null>(null)
  const [lookupPinModal, setLookupPinModal] = useState<string | null>(null)

  // Division form fields
  const [divCircle, setDivCircle] = useState('')
  const [divRegion, setDivRegion] = useState('')
  const [divName, setDivName] = useState('')
  const [divStateId, setDivStateId] = useState<string>('')
  const [divZoneId, setDivZoneId] = useState<string>('')
  const [divIsAps, setDivIsAps] = useState(false)

  // Pincode & Post Office shared form fields
  const [pinCodeVal, setPinCodeVal] = useState('')
  const [pinPrimaryOffice, setPinPrimaryOffice] = useState('')
  const [pinPrimaryType, setPinPrimaryType] = useState('PO')
  const [pinDeliveryAvail, setPinDeliveryAvail] = useState(true)
  const [geoStateId, setGeoStateId] = useState<string>('')
  const [geoCityId, setGeoCityId] = useState<string>('')
  const [geoZoneId, setGeoZoneId] = useState<string>('')
  const [geoCircle, setGeoCircle] = useState('')
  const [geoRegion, setGeoRegion] = useState('')
  const [geoDivision, setGeoDivision] = useState('')
  const [geoLat, setGeoLat] = useState('')
  const [geoLon, setGeoLon] = useState('')
  const [geoIsAps, setGeoIsAps] = useState(false)

  // Post Office specific fields
  const [poName, setPoName] = useState('')
  const [poType, setPoType] = useState('BO')
  const [poDeliveryStatus, setPoDeliveryStatus] = useState<'Delivery' | 'Non Delivery'>('Delivery')

  const [isActive, setIsActive] = useState(true)

  const defaultCountryId = useMemo(() => {
    return countries.find((c) => c.code === 'IN')?.id || countries[0]?.id || 1
  }, [countries])

  const citiesForSelectedState = useMemo(() => {
    if (!geoStateId) return cities.slice(0, 100)
    return cities.filter((c) => String(c.state_id) === String(geoStateId))
  }, [cities, geoStateId])

  const openCreateForm = () => {
    setEditingItem(null)
    setIsActive(true)
    onFeedback(null)

    if (entity === 'divisions') {
      setDivCircle('')
      setDivRegion('')
      setDivName('')
      setDivStateId(stateFilter !== 'ALL' ? stateFilter : '')
      setDivZoneId(zoneFilter !== 'ALL' ? zoneFilter : '')
      setDivIsAps(false)
    } else if (entity === 'pincodes') {
      setPinCodeVal('')
      setPinPrimaryOffice('')
      setPinPrimaryType('PO')
      setPinDeliveryAvail(true)
      setGeoStateId(stateFilter !== 'ALL' ? stateFilter : '')
      setGeoCityId('')
      setGeoZoneId(zoneFilter !== 'ALL' ? zoneFilter : '')
      setGeoCircle('')
      setGeoRegion('')
      setGeoDivision('')
      setGeoLat('')
      setGeoLon('')
      setGeoIsAps(false)
    } else {
      setPoName('')
      setPinCodeVal(searchInput && /^\d{6}$/.test(searchInput.trim()) ? searchInput.trim() : '')
      setPoType('BO')
      setPoDeliveryStatus('Delivery')
      setGeoStateId(stateFilter !== 'ALL' ? stateFilter : '')
      setGeoCityId('')
      setGeoZoneId('')
      setGeoCircle('')
      setGeoRegion('')
      setGeoDivision('')
      setGeoLat('')
      setGeoLon('')
      setGeoIsAps(false)
    }
    setIsFormOpen(true)
  }

  useEffect(() => {
    if (createSignal > 0) {
      openCreateForm()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal])

  const openEditForm = (item: any) => {
    setEditingItem(item)
    setIsActive(Boolean(item.is_active))
    onFeedback(null)

    if (entity === 'divisions') {
      setDivCircle(item.circle_name || '')
      setDivRegion(item.region_name || '')
      setDivName(item.division_name || '')
      setDivStateId(item.state_id ? String(item.state_id) : '')
      setDivZoneId(item.zone_id ? String(item.zone_id) : '')
      setDivIsAps(Boolean(item.is_aps_defense))
    } else if (entity === 'pincodes') {
      setPinCodeVal(item.pincode || '')
      setPinPrimaryOffice(item.primary_office || '')
      setPinPrimaryType(item.primary_office_type || 'PO')
      setPinDeliveryAvail(Boolean(item.delivery_available))
      setGeoStateId(item.state_id ? String(item.state_id) : '')
      setGeoCityId(item.city_id ? String(item.city_id) : '')
      setGeoZoneId(item.zone_id ? String(item.zone_id) : '')
      setGeoCircle(item.circle_name || '')
      setGeoRegion(item.region_name || '')
      setGeoDivision(item.division_name || '')
      setGeoLat(item.latitude !== null && item.latitude !== undefined ? String(item.latitude) : '')
      setGeoLon(item.longitude !== null && item.longitude !== undefined ? String(item.longitude) : '')
      setGeoIsAps(Boolean(item.is_aps_defense))
    } else {
      setPoName(item.office_name || '')
      setPinCodeVal(item.pincode || '')
      setPoType(item.office_type || 'BO')
      setPoDeliveryStatus(item.delivery_status === 'Non Delivery' ? 'Non Delivery' : 'Delivery')
      setGeoStateId(item.state_id ? String(item.state_id) : '')
      setGeoCityId(item.city_id ? String(item.city_id) : '')
      setGeoZoneId(item.zone_id ? String(item.zone_id) : '')
      setGeoCircle(item.circle_name || '')
      setGeoRegion(item.region_name || '')
      setGeoDivision(item.division_name || '')
      setGeoLat(item.latitude !== null && item.latitude !== undefined ? String(item.latitude) : '')
      setGeoLon(item.longitude !== null && item.longitude !== undefined ? String(item.longitude) : '')
      setGeoIsAps(Boolean(item.is_aps_defense))
    }
    setIsFormOpen(true)
  }

  // Server-paginated queries
  const queryParams = {
    page,
    limit: 25,
    search: debouncedSearch.trim() || undefined,
    state_id: stateFilter !== 'ALL' ? stateFilter : undefined,
    zone_id: zoneFilter !== 'ALL' ? zoneFilter : undefined,
    circle_name: entity === 'divisions' && circleFilter !== 'ALL' ? circleFilter : undefined,
    office_type: entity === 'post-offices' && officeTypeFilter !== 'ALL' ? officeTypeFilter : undefined,
    delivery_status: entity === 'post-offices' && deliveryFilter !== 'ALL' ? deliveryFilter : undefined,
    delivery_available:
      entity === 'pincodes' && deliveryFilter !== 'ALL' ? (deliveryFilter === 'Delivery' ? '1' : '0') : undefined,
    is_geo_verified: entity !== 'divisions' && geoFilter !== 'ALL' ? geoFilter : undefined,
    status: statusFilter !== 'ALL' ? statusFilter : undefined,
  }

  const { data: queryResult, isLoading, isFetching } = useQuery<PaginatedMasterResponse<any>>({
    queryKey: [`masters-${entity}`, queryParams],
    queryFn: async () => {
      if (entity === 'divisions') {
        return (await mastersApi.getDivisions(queryParams)) as PaginatedMasterResponse<PostalDivisionMaster>
      }
      if (entity === 'pincodes') {
        return (await mastersApi.getPincodes(queryParams)) as PaginatedMasterResponse<PincodeMaster>
      }
      return (await mastersApi.getPostOffices(queryParams)) as PaginatedMasterResponse<PostOfficeMaster>
    },
  })

  const { data: lookupData, isLoading: loadingLookup } = useQuery<PincodeLookupResult | null>({
    queryKey: ['pincode-lookup', lookupPinModal],
    queryFn: () => (lookupPinModal ? mastersApi.lookupPincode(lookupPinModal) : Promise.resolve(null)),
    enabled: !!lookupPinModal,
  })

  const items = queryResult?.items || []
  const total = queryResult?.total || 0
  const totalPages = queryResult?.total_pages || 1
  const circlesList = queryResult?.circles || []
  const stats = queryResult?.stats

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: [`masters-${entity}`] })
    if (entity === 'post-offices') {
      queryClient.invalidateQueries({ queryKey: ['masters-pincodes'] })
    }
    if (entity === 'pincodes') {
      queryClient.invalidateQueries({ queryKey: ['masters-zones'] })
    }
  }

  const createMutation = useMutation({
    mutationFn: async (payload: any) => {
      if (entity === 'divisions') return mastersApi.createDivision(payload)
      if (entity === 'pincodes') return mastersApi.createPincode(payload)
      return mastersApi.createPostOffice(payload)
    },
    onSuccess: () => {
      invalidate()
      setIsFormOpen(false)
      onFeedback({ type: 'success', message: `${singularLabel} created successfully.` })
    },
    onError: (err: any) => {
      onFeedback({ type: 'error', message: err.response?.data?.message || err.message || 'Operation failed.' })
    },
  })

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: any }) => {
      if (entity === 'divisions') return mastersApi.updateDivision(id, data)
      if (entity === 'pincodes') return mastersApi.updatePincode(id, data)
      return mastersApi.updatePostOffice(id, data)
    },
    onSuccess: () => {
      invalidate()
      setIsFormOpen(false)
      onFeedback({ type: 'success', message: `${singularLabel} updated successfully.` })
    },
    onError: (err: any) => {
      onFeedback({ type: 'error', message: err.response?.data?.message || err.message || 'Operation failed.' })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      if (entity === 'divisions') return mastersApi.deleteDivision(id)
      if (entity === 'pincodes') return mastersApi.deletePincode(id)
      return mastersApi.deletePostOffice(id)
    },
    onSuccess: () => {
      invalidate()
      setIsDeleteOpen(false)
      setDeletingItem(null)
      onFeedback({ type: 'success', message: `${singularLabel} deleted successfully.` })
    },
    onError: (err: any) => {
      setIsDeleteOpen(false)
      onFeedback({ type: 'error', message: err.response?.data?.message || err.message || 'Deletion failed.' })
    },
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    let payload: any = { is_active: isActive ? 1 : 0 }

    if (entity === 'divisions') {
      if (!divCircle.trim() || !divName.trim()) {
        onFeedback({ type: 'error', message: 'Circle Name and Division Name are required.' })
        return
      }
      payload = {
        ...payload,
        country_id: defaultCountryId,
        circle_name: divCircle.trim(),
        region_name: divRegion.trim() || null,
        division_name: divName.trim(),
        state_id: divStateId ? Number(divStateId) : null,
        zone_id: divZoneId ? Number(divZoneId) : null,
        is_aps_defense: divIsAps ? 1 : 0,
      }
    } else if (entity === 'pincodes') {
      if (!/^[0-9]{4,10}$/.test(pinCodeVal.trim())) {
        onFeedback({ type: 'error', message: 'Please enter a valid numeric PIN code (4-10 digits).' })
        return
      }
      payload = {
        ...payload,
        country_id: defaultCountryId,
        pincode: pinCodeVal.trim(),
        primary_office: pinPrimaryOffice.trim() || null,
        primary_office_type: pinPrimaryType,
        delivery_available: pinDeliveryAvail ? 1 : 0,
        state_id: geoStateId ? Number(geoStateId) : null,
        city_id: geoCityId ? Number(geoCityId) : null,
        zone_id: geoZoneId ? Number(geoZoneId) : null,
        circle_name: geoCircle.trim() || 'India Circle',
        region_name: geoRegion.trim() || null,
        division_name: geoDivision.trim() || null,
        latitude: geoLat.trim() || null,
        longitude: geoLon.trim() || null,
        is_aps_defense: geoIsAps ? 1 : 0,
      }
    } else {
      if (!poName.trim() || !/^[0-9]{4,10}$/.test(pinCodeVal.trim())) {
        onFeedback({ type: 'error', message: 'Post Office Name and valid numeric PIN code are required.' })
        return
      }
      payload = {
        ...payload,
        office_name: poName.trim(),
        pincode: pinCodeVal.trim(),
        office_type: poType,
        delivery_status: poDeliveryStatus,
        state_id: geoStateId ? Number(geoStateId) : null,
        city_id: geoCityId ? Number(geoCityId) : null,
        zone_id: geoZoneId ? Number(geoZoneId) : null,
        circle_name: geoCircle.trim() || 'India Circle',
        region_name: geoRegion.trim() || null,
        division_name: geoDivision.trim() || 'General Division',
        latitude: geoLat.trim() || null,
        longitude: geoLon.trim() || null,
        is_aps_defense: geoIsAps ? 1 : 0,
      }
    }

    if (editingItem) {
      updateMutation.mutate({ id: editingItem.id, data: payload })
    } else {
      createMutation.mutate(payload)
    }
  }

  const hasFilters =
    searchInput.trim() !== '' ||
    stateFilter !== 'ALL' ||
    zoneFilter !== 'ALL' ||
    circleFilter !== 'ALL' ||
    officeTypeFilter !== 'ALL' ||
    deliveryFilter !== 'ALL' ||
    geoFilter !== 'ALL' ||
    statusFilter !== 'ALL'

  const resetFilters = () => {
    setSearchInput('')
    setDebouncedSearch('')
    setStateFilter('ALL')
    setZoneFilter('ALL')
    setCircleFilter('ALL')
    setOfficeTypeFilter('ALL')
    setDeliveryFilter('ALL')
    setGeoFilter('ALL')
    setStatusFilter('ALL')
    setPage(1)
  }

  return (
    <div className="space-y-4">
      {entity === 'pincodes' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => {
              setStatusFilter('ALL')
              setDeliveryFilter('ALL')
              setGeoFilter('ALL')
              setPage(1)
            }}
            aria-pressed={statusFilter === 'ALL' && deliveryFilter === 'ALL'}
            className={`text-left bg-white p-3 px-3.5 rounded-lg border flex items-center justify-between shadow-2xs transition-colors cursor-pointer ${
              statusFilter === 'ALL' && deliveryFilter === 'ALL'
                ? 'border-zinc-900 ring-1 ring-zinc-900'
                : 'border-zinc-200 hover:border-zinc-300'
            }`}
          >
            <div className="min-w-0">
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Total Pincodes</p>
              <p className="text-lg font-bold text-zinc-900 leading-tight mt-0.5 font-mono">
                {(stats?.total ?? total).toLocaleString('en-IN')}
              </p>
              <p className="text-[10px] text-zinc-500 mt-0.5 truncate">Indexed 6-digit PINs</p>
            </div>
            <div className="w-8 h-8 rounded-md bg-zinc-100 flex items-center justify-center text-zinc-700 shrink-0">
              <Hash className="w-4 h-4" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter((prev) => (prev === 'active' ? 'ALL' : 'active'))
              setPage(1)
            }}
            aria-pressed={statusFilter === 'active'}
            className={`text-left bg-white p-3 px-3.5 rounded-lg border flex items-center justify-between shadow-2xs transition-colors cursor-pointer ${
              statusFilter === 'active'
                ? 'border-emerald-700 ring-1 ring-emerald-700'
                : 'border-zinc-200 hover:border-zinc-300'
            }`}
          >
            <div className="min-w-0">
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Active</p>
              <p className="text-lg font-bold text-emerald-700 leading-tight mt-0.5 font-mono">
                {(stats?.active ?? 0).toLocaleString('en-IN')}
              </p>
              <p className="text-[10px] text-zinc-500 mt-0.5 truncate">Click to filter active</p>
            </div>
            <div className="w-8 h-8 rounded-md bg-emerald-50 flex items-center justify-center text-emerald-700 shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter((prev) => (prev === 'inactive' ? 'ALL' : 'inactive'))
              setPage(1)
            }}
            aria-pressed={statusFilter === 'inactive'}
            className={`text-left bg-white p-3 px-3.5 rounded-lg border flex items-center justify-between shadow-2xs transition-colors cursor-pointer ${
              statusFilter === 'inactive'
                ? 'border-amber-700 ring-1 ring-amber-700'
                : 'border-zinc-200 hover:border-zinc-300'
            }`}
          >
            <div className="min-w-0">
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Inactive</p>
              <p className="text-lg font-bold text-amber-700 leading-tight mt-0.5 font-mono">
                {(stats?.inactive ?? 0).toLocaleString('en-IN')}
              </p>
              <p className="text-[10px] text-zinc-500 mt-0.5 truncate">Click to filter inactive</p>
            </div>
            <div className="w-8 h-8 rounded-md bg-amber-50 flex items-center justify-center text-amber-700 shrink-0">
              <XCircle className="w-4 h-4" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setDeliveryFilter((prev) => (prev === 'Delivery' ? 'ALL' : 'Delivery'))
              setPage(1)
            }}
            aria-pressed={deliveryFilter === 'Delivery'}
            className={`text-left bg-white p-3 px-3.5 rounded-lg border flex items-center justify-between shadow-2xs transition-colors cursor-pointer ${
              deliveryFilter === 'Delivery'
                ? 'border-blue-700 ring-1 ring-blue-700'
                : 'border-zinc-200 hover:border-zinc-300'
            }`}
          >
            <div className="min-w-0">
              <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">Delivery Available</p>
              <p className="text-lg font-bold text-zinc-900 leading-tight mt-0.5 font-mono">
                {(stats?.delivery_available ?? 0).toLocaleString('en-IN')}
              </p>
              <p className="text-[10px] text-zinc-500 mt-0.5 truncate">
                {(stats?.geo_verified ?? 0).toLocaleString('en-IN')} GPS verified
              </p>
            </div>
            <div className="w-8 h-8 rounded-md bg-blue-50 flex items-center justify-center text-blue-700 shrink-0">
              <Truck className="w-4 h-4" />
            </div>
          </button>
        </div>
      )}

      {/* Search & Server Filters */}
      <Card className="border-zinc-200 shadow-2xs">
        <CardContent className="p-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-zinc-400" />
              <Input
                type="text"
                aria-label={`Search ${singularLabel} records`}
                placeholder={
                  entity === 'divisions'
                    ? 'Search circle, region, division, or state...'
                    : entity === 'pincodes'
                    ? 'Search 6-digit PIN, district, primary office, division...'
                    : 'Search post office name, 6-digit PIN, district, division...'
                }
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="h-8 pl-8 text-xs bg-zinc-50/50 border-zinc-200 focus:bg-white"
              />
            </div>

            {entity === 'divisions' && circlesList.length > 0 && (
              <select
                aria-label="Filter by postal circle"
                value={circleFilter}
                onChange={(e) => {
                  setCircleFilter(e.target.value)
                  setPage(1)
                }}
                className="h-8 px-2.5 text-xs bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-700"
              >
                <option value="ALL">All Circles ({circlesList.length})</option>
                {circlesList.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Filter by state"
              value={stateFilter}
              onChange={(e) => {
                setStateFilter(e.target.value)
                setPage(1)
              }}
              className="h-8 px-2.5 text-xs bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-700 max-w-[190px]"
            >
              <option value="ALL">All States</option>
              {states.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.name}
                </option>
              ))}
            </select>

            {entity !== 'post-offices' && (
              <select
                aria-label="Filter by zone"
                value={zoneFilter}
                onChange={(e) => {
                  setZoneFilter(e.target.value)
                  setPage(1)
                }}
                className="h-8 px-2.5 text-xs bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-700"
              >
                <option value="ALL">All Zones</option>
                {zones.map((z) => (
                  <option key={z.id} value={String(z.id)}>
                    {z.name}
                  </option>
                ))}
              </select>
            )}

            {entity === 'post-offices' && (
              <select
                aria-label="Filter by office type"
                value={officeTypeFilter}
                onChange={(e) => {
                  setOfficeTypeFilter(e.target.value)
                  setPage(1)
                }}
                className="h-8 px-2.5 text-xs bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-700"
              >
                <option value="ALL">All Types (HO/PO/BO)</option>
                <option value="HO">HO (Head Office)</option>
                <option value="PO">PO (Post Office)</option>
                <option value="BO">BO (Branch Office)</option>
              </select>
            )}

            {entity !== 'divisions' && (
              <>
                <select
                  aria-label="Filter by delivery status"
                  value={deliveryFilter}
                  onChange={(e) => {
                    setDeliveryFilter(e.target.value)
                    setPage(1)
                  }}
                  className="h-8 px-2.5 text-xs bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-700"
                >
                  <option value="ALL">Delivery: All</option>
                  <option value="Delivery">Delivery Only</option>
                  <option value="Non Delivery">Non Delivery</option>
                </select>
                <select
                  aria-label="Filter by GPS verification"
                  value={geoFilter}
                  onChange={(e) => {
                    setGeoFilter(e.target.value)
                    setPage(1)
                  }}
                  className="h-8 px-2.5 text-xs bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-700"
                >
                  <option value="ALL">GPS: All</option>
                  <option value="1">Verified Coords</option>
                  <option value="0">Missing / Flagged</option>
                </select>
              </>
            )}

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setPage(1)
              }}
              className="h-8 px-2.5 text-xs bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-700"
            >
              <option value="ALL">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>

            {hasFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetFilters}
                className="h-8 px-2.5 text-xs border-zinc-200 text-zinc-600"
              >
                <RotateCcw className="w-3 h-3 mr-1" />
                Reset
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Server-Paginated Table */}
      <Card className="border-zinc-200 shadow-2xs overflow-hidden">
        <div
          tabIndex={0}
          role="region"
          aria-label={`${singularLabel} directory table`}
          className="overflow-x-auto"
        >
          <Table className="min-w-[880px]">
            <caption className="sr-only">{singularLabel} Directory</caption>
            <TableHeader className="bg-zinc-50/80 border-b border-zinc-200">
              <TableRow>
                <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px] w-12 text-center">
                  #
                </TableHead>

                {entity === 'divisions' && (
                  <>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Division Name</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Region</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Postal Circle</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">State & Zone</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px] text-center">PINs</TableHead>
                  </>
                )}

                {entity === 'pincodes' && (
                  <>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">PIN Code</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Primary Office</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">City / District</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">State & Zone</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Circle / Division</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px] text-center">Offices / Delivery</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">GPS Coordinates</TableHead>
                  </>
                )}

                {entity === 'post-offices' && (
                  <>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Post Office Name</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">PIN Code</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Type & Delivery</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">District & State</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Circle / Region / Division</TableHead>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">GPS Coordinates</TableHead>
                  </>
                )}

                <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px] text-center">Status</TableHead>
                <TableHead scope="col" className="text-right font-semibold text-zinc-600 text-[11px]">Action</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={10} className="text-center py-8 text-xs text-zinc-500">
                    Loading {singularLabel.toLowerCase()} records...
                  </TableCell>
                </TableRow>
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="text-center py-8 text-xs text-zinc-500">
                    No matching {singularLabel.toLowerCase()} records found.
                  </TableCell>
                </TableRow>
              ) : (
                items.map((item: any, idx: number) => {
                  const rowNo = (page - 1) * 25 + idx + 1
                  return (
                    <TableRow key={item.id} className="hover:bg-zinc-50/60 border-b border-zinc-100 transition-colors">
                      <TableCell className="text-center font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                        {rowNo}
                      </TableCell>

                      {entity === 'divisions' && (
                        <>
                          <TableCell className="whitespace-nowrap font-medium text-xs text-zinc-900">
                            <div className="flex items-center gap-1.5">
                              <span>{item.division_name}</span>
                              {Boolean(item.is_aps_defense) && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                  <Shield className="w-2.5 h-2.5" />
                                  APS
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-zinc-600">
                            {item.region_name || '—'}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-zinc-700">
                            {item.circle_name}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs">
                            <div className="text-zinc-800">{item.state_name || 'Defense / APS'}</div>
                            {item.zone_name && (
                              <div className="text-[10px] text-zinc-500">{item.zone_name}</div>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-center font-mono text-xs text-zinc-700">
                            {item.pincode_count ?? 0}
                          </TableCell>
                        </>
                      )}

                      {entity === 'pincodes' && (
                        <>
                          <TableCell className="whitespace-nowrap font-mono font-semibold text-xs text-zinc-900">
                            <button
                              type="button"
                              onClick={() => setLookupPinModal(item.pincode)}
                              className="inline-flex items-center gap-1 hover:underline text-zinc-900 cursor-pointer"
                              title="Inspect all offices under this PIN"
                            >
                              {item.pincode}
                              <Eye className="w-3 h-3 text-zinc-400" />
                            </button>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs">
                            <div className="font-medium text-zinc-800">{item.primary_office || '—'}</div>
                            {item.primary_office_type && (
                              <span className="inline-block text-[10px] px-1.5 py-0.2 rounded bg-zinc-100 text-zinc-600 border border-zinc-200 mt-0.5 font-mono">
                                {item.primary_office_type}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-zinc-800">
                            {item.city_name_display || item.district_name || '—'}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs">
                            <div className="text-zinc-800">
                              {item.state_name_display || item.state_name || 'Defense / APS'}
                            </div>
                            {item.zone_name && (
                              <div className="text-[10px] text-zinc-500">{item.zone_name}</div>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs">
                            <div className="text-zinc-700">{item.division_name || '—'}</div>
                            <div className="text-[10px] text-zinc-400">
                              {[item.region_name, item.circle_name].filter(Boolean).join(' · ')}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-center">
                            <div className="flex flex-col items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => setLookupPinModal(item.pincode)}
                                className="text-[11px] font-mono font-medium text-blue-700 hover:underline cursor-pointer"
                              >
                                {item.office_count} office{Number(item.office_count) === 1 ? '' : 's'}
                              </button>
                              <span
                                className={`text-[9px] px-1.5 py-0.2 rounded font-medium ${
                                  item.delivery_available
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                                }`}
                              >
                                {item.delivery_available ? 'Delivery' : 'Non Delivery'}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap font-mono text-[11px]">
                            {item.latitude && item.longitude ? (
                              <a
                                href={`https://www.google.com/maps?q=${item.latitude},${item.longitude}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-zinc-700 hover:text-zinc-950 hover:underline"
                              >
                                <MapPin className="w-3 h-3 text-emerald-600 shrink-0" />
                                {Number(item.latitude).toFixed(4)}, {Number(item.longitude).toFixed(4)}
                              </a>
                            ) : (
                              <span className="text-zinc-400">No verified GPS</span>
                            )}
                          </TableCell>
                        </>
                      )}

                      {entity === 'post-offices' && (
                        <>
                          <TableCell className="whitespace-nowrap font-medium text-xs text-zinc-900">
                            <div className="flex items-center gap-1.5">
                              <span>{item.office_name}</span>
                              {Boolean(item.is_aps_defense) && (
                                <span className="text-[9px] px-1 rounded bg-amber-50 text-amber-700 border border-amber-200 font-semibold">
                                  APS
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap font-mono text-xs font-semibold text-zinc-800">
                            <button
                              type="button"
                              onClick={() => setLookupPinModal(item.pincode)}
                              className="hover:underline cursor-pointer"
                            >
                              {item.pincode}
                            </button>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200 font-semibold">
                                {item.office_type}
                              </span>
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                  item.delivery_status === 'Delivery'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                                }`}
                              >
                                {item.delivery_status}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs">
                            <div className="text-zinc-800">{item.city_name_display || item.district_name || '—'}</div>
                            <div className="text-[10px] text-zinc-500">
                              {item.state_name_display || item.state_name || 'Defense / APS'}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs">
                            <div className="text-zinc-700">{item.division_name}</div>
                            <div className="text-[10px] text-zinc-400">
                              {[item.region_name, item.circle_name].filter(Boolean).join(' · ')}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap font-mono text-[11px]">
                            {item.latitude && item.longitude ? (
                              <a
                                href={`https://www.google.com/maps?q=${item.latitude},${item.longitude}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-zinc-700 hover:text-zinc-950 hover:underline"
                              >
                                <CheckCircle className="w-3 h-3 text-emerald-600 shrink-0" />
                                {Number(item.latitude).toFixed(4)}, {Number(item.longitude).toFixed(4)}
                              </a>
                            ) : item.raw_latitude || item.raw_longitude ? (
                              <span
                                className="inline-flex items-center gap-1 text-amber-600"
                                title={`Unverified raw CSV coords: ${item.raw_latitude || ''}, ${item.raw_longitude || ''}`}
                              >
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                Flagged raw
                              </span>
                            ) : (
                              <span className="text-zinc-400">NA</span>
                            )}
                          </TableCell>
                        </>
                      )}

                      <TableCell className="text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => updateMutation.mutate({ id: item.id, data: { is_active: item.is_active ? 0 : 1 } })}
                          disabled={updateMutation.isPending}
                          aria-label={`Toggle status for ${item.name}`}
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                            item.is_active
                              ? 'bg-zinc-900 text-white hover:bg-zinc-700'
                              : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 border border-zinc-200'
                          }`}
                        >
                          {item.is_active ? 'Active' : 'Inactive'}
                        </button>
                      </TableCell>

                      <TableCell className="text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditForm(item)}
                            aria-label={`Edit ${item.name}`}
                            className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setDeletingItem(item)
                              setIsDeleteOpen(true)
                            }}
                            aria-label={`Delete ${item.name}`}
                            className="h-7 w-7 p-0 text-zinc-400 hover:text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Server Pagination Footer */}
        <div className="px-4 py-2.5 bg-zinc-50/70 border-t border-zinc-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-zinc-600">
          <div>
            Showing{' '}
            <span className="font-mono font-semibold text-zinc-900">
              {total === 0 ? 0 : (page - 1) * 25 + 1}
            </span>
            –
            <span className="font-mono font-semibold text-zinc-900">
              {Math.min(page * 25, total)}
            </span>{' '}
            of <span className="font-mono font-semibold text-zinc-900">{total.toLocaleString('en-IN')}</span>{' '}
            records {isFetching && !isLoading ? '(refreshing...)' : ''}
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-7 px-2 text-xs border-zinc-200"
            >
              <ChevronLeft className="w-3.5 h-3.5 mr-0.5" />
              Prev
            </Button>
            <span className="px-2 font-mono text-[11px]">
              Page {page} / {totalPages.toLocaleString('en-IN')}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-7 px-2 text-xs border-zinc-200"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
            </Button>
          </div>
        </div>
      </Card>

      {/* Add / Edit Dialog */}
      <Dialog
        open={isFormOpen}
        onOpenChange={setIsFormOpen}
        maxWidth="max-w-lg"
        ariaLabel={editingItem ? `Edit ${singularLabel}` : `Add New ${singularLabel}`}
      >
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold text-zinc-900">
            {editingItem ? `Edit ${singularLabel}` : `Add New ${singularLabel}`}
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Manage geo, postal hierarchy, delivery serviceability, and coordinates.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3 mt-4">
          {entity === 'divisions' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="divCircleInput" className="text-[11px] font-medium text-zinc-700">
                    Circle Name *
                  </Label>
                  <Input
                    id="divCircleInput"
                    required
                    autoFocus
                    placeholder="e.g. Maharashtra Circle"
                    value={divCircle}
                    onChange={(e) => setDivCircle(e.target.value)}
                    className="h-8 text-xs mt-1 bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="divRegionInput" className="text-[11px] font-medium text-zinc-700">
                    Region Name
                  </Label>
                  <Input
                    id="divRegionInput"
                    placeholder="e.g. Pune Region"
                    value={divRegion}
                    onChange={(e) => setDivRegion(e.target.value)}
                    className="h-8 text-xs mt-1 bg-zinc-50/50"
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="divNameInput" className="text-[11px] font-medium text-zinc-700">
                  Division Name *
                </Label>
                <Input
                  id="divNameInput"
                  required
                  placeholder="e.g. Pune City East Division"
                  value={divName}
                  onChange={(e) => setDivName(e.target.value)}
                  className="h-8 text-xs mt-1 bg-zinc-50/50"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="divStateSelect" className="text-[11px] font-medium text-zinc-700">
                    State / UT
                  </Label>
                  <select
                    id="divStateSelect"
                    value={divStateId}
                    onChange={(e) => setDivStateId(e.target.value)}
                    className="w-full h-8 px-2 text-xs mt-1 bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-800"
                  >
                    <option value="">Defense / Unlinked</option>
                    {states.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="divZoneSelect" className="text-[11px] font-medium text-zinc-700">
                    Zone
                  </Label>
                  <select
                    id="divZoneSelect"
                    value={divZoneId}
                    onChange={(e) => setDivZoneId(e.target.value)}
                    className="w-full h-8 px-2 text-xs mt-1 bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-800"
                  >
                    <option value="">Select Zone...</option>
                    {zones.map((z) => (
                      <option key={z.id} value={String(z.id)}>
                        {z.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="divApsCheck"
                  checked={divIsAps}
                  onChange={(e) => setDivIsAps(e.target.checked)}
                  className="rounded border-zinc-300"
                />
                <label htmlFor="divApsCheck" className="text-xs text-zinc-700">
                  Army Postal Service (APS / Defense Circle)
                </label>
              </div>
            </>
          )}

          {(entity === 'pincodes' || entity === 'post-offices') && (
            <>
              {entity === 'post-offices' && (
                <div>
                  <Label htmlFor="poNameInput" className="text-[11px] font-medium text-zinc-700">
                    Post Office / Locality Name *
                  </Label>
                  <Input
                    id="poNameInput"
                    required
                    autoFocus
                    placeholder="e.g. Andheri East S.O"
                    value={poName}
                    onChange={(e) => setPoName(e.target.value)}
                    className="h-8 text-xs mt-1 bg-zinc-50/50"
                  />
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label htmlFor="geoPinInput" className="text-[11px] font-medium text-zinc-700">
                    PIN Code *
                  </Label>
                  <Input
                    id="geoPinInput"
                    required
                    autoFocus={entity === 'pincodes'}
                    placeholder="400093"
                    value={pinCodeVal}
                    onChange={(e) => setPinCodeVal(e.target.value.replace(/[^0-9]/g, '').slice(0, 10))}
                    className="h-8 text-xs mt-1 font-mono bg-zinc-50/50"
                  />
                </div>
                {entity === 'pincodes' ? (
                  <>
                    <div>
                      <Label htmlFor="pinPrimaryInput" className="text-[11px] font-medium text-zinc-700">
                        Primary Office
                      </Label>
                      <Input
                        id="pinPrimaryInput"
                        placeholder="e.g. Andheri East H.O"
                        value={pinPrimaryOffice}
                        onChange={(e) => setPinPrimaryOffice(e.target.value)}
                        className="h-8 text-xs mt-1 bg-zinc-50/50"
                      />
                    </div>
                    <div>
                      <Label htmlFor="pinTypeSelect" className="text-[11px] font-medium text-zinc-700">
                        Office Type
                      </Label>
                      <select
                        id="pinTypeSelect"
                        value={pinPrimaryType}
                        onChange={(e) => setPinPrimaryType(e.target.value)}
                        className="w-full h-8 px-2 text-xs mt-1 bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-800"
                      >
                        <option value="HO">HO</option>
                        <option value="PO">PO</option>
                        <option value="BO">BO</option>
                      </select>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <Label htmlFor="poTypeSelect" className="text-[11px] font-medium text-zinc-700">
                        Office Type
                      </Label>
                      <select
                        id="poTypeSelect"
                        value={poType}
                        onChange={(e) => setPoType(e.target.value)}
                        className="w-full h-8 px-2 text-xs mt-1 bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-800"
                      >
                        <option value="HO">HO (Head Office)</option>
                        <option value="PO">PO (Post Office)</option>
                        <option value="BO">BO (Branch Office)</option>
                      </select>
                    </div>
                    <div>
                      <Label htmlFor="poDelSelect" className="text-[11px] font-medium text-zinc-700">
                        Delivery Status
                      </Label>
                      <select
                        id="poDelSelect"
                        value={poDeliveryStatus}
                        onChange={(e) => setPoDeliveryStatus(e.target.value as 'Delivery' | 'Non Delivery')}
                        className="w-full h-8 px-2 text-xs mt-1 bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-800"
                      >
                        <option value="Delivery">Delivery</option>
                        <option value="Non Delivery">Non Delivery</option>
                      </select>
                    </div>
                  </>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label htmlFor="geoStateSelect" className="text-[11px] font-medium text-zinc-700">
                    State
                  </Label>
                  <select
                    id="geoStateSelect"
                    value={geoStateId}
                    onChange={(e) => {
                      const nextSt = e.target.value
                      setGeoStateId(nextSt)
                      setGeoCityId('')
                      const matched = states.find((s) => String(s.id) === nextSt)
                      if (matched?.zone_id) setGeoZoneId(String(matched.zone_id))
                      if (matched?.postal_circle && !geoCircle) setGeoCircle(matched.postal_circle)
                    }}
                    className="w-full h-8 px-2 text-xs mt-1 bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-800"
                  >
                    <option value="">None / APS</option>
                    {states.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="geoCitySelect" className="text-[11px] font-medium text-zinc-700">
                    City / District
                  </Label>
                  <select
                    id="geoCitySelect"
                    value={geoCityId}
                    onChange={(e) => setGeoCityId(e.target.value)}
                    className="w-full h-8 px-2 text-xs mt-1 bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-800"
                  >
                    <option value="">Select City/District...</option>
                    {citiesForSelectedState.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="geoZoneSelect" className="text-[11px] font-medium text-zinc-700">
                    Zone
                  </Label>
                  <select
                    id="geoZoneSelect"
                    value={geoZoneId}
                    onChange={(e) => setGeoZoneId(e.target.value)}
                    className="w-full h-8 px-2 text-xs mt-1 bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-800"
                  >
                    <option value="">Select Zone...</option>
                    {zones.map((z) => (
                      <option key={z.id} value={String(z.id)}>
                        {z.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label htmlFor="geoCircleInput" className="text-[11px] font-medium text-zinc-700">
                    Circle
                  </Label>
                  <Input
                    id="geoCircleInput"
                    placeholder="e.g. Maharashtra Circle"
                    value={geoCircle}
                    onChange={(e) => setGeoCircle(e.target.value)}
                    className="h-8 text-xs mt-1 bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="geoRegionInput" className="text-[11px] font-medium text-zinc-700">
                    Region
                  </Label>
                  <Input
                    id="geoRegionInput"
                    placeholder="e.g. Mumbai Region"
                    value={geoRegion}
                    onChange={(e) => setGeoRegion(e.target.value)}
                    className="h-8 text-xs mt-1 bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="geoDivisionInput" className="text-[11px] font-medium text-zinc-700">
                    Division
                  </Label>
                  <Input
                    id="geoDivisionInput"
                    placeholder="e.g. Mumbai North"
                    value={geoDivision}
                    onChange={(e) => setGeoDivision(e.target.value)}
                    className="h-8 text-xs mt-1 bg-zinc-50/50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="geoLatInput" className="text-[11px] font-medium text-zinc-700">
                    Latitude (India 6.0 – 38.0)
                  </Label>
                  <Input
                    id="geoLatInput"
                    placeholder="e.g. 19.1136"
                    value={geoLat}
                    onChange={(e) => setGeoLat(e.target.value)}
                    className="h-8 text-xs mt-1 font-mono bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="geoLonInput" className="text-[11px] font-medium text-zinc-700">
                    Longitude (India 68.0 – 98.0)
                  </Label>
                  <Input
                    id="geoLonInput"
                    placeholder="e.g. 72.8697"
                    value={geoLon}
                    onChange={(e) => setGeoLon(e.target.value)}
                    className="h-8 text-xs mt-1 font-mono bg-zinc-50/50"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                {entity === 'pincodes' && (
                  <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pinDeliveryAvail}
                      onChange={(e) => setPinDeliveryAvail(e.target.checked)}
                      className="rounded border-zinc-300"
                    />
                    Delivery Serviceable
                  </label>
                )}
                <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={geoIsAps}
                    onChange={(e) => setGeoIsAps(e.target.checked)}
                    className="rounded border-zinc-300"
                  />
                  APS Defense Postal
                </label>
              </div>
            </>
          )}

          <div className="flex items-center gap-2 pt-2 border-t border-zinc-100">
            <input
              type="checkbox"
              id="geoIsActiveToggle"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="rounded border-zinc-300"
            />
            <label htmlFor="geoIsActiveToggle" className="text-xs text-zinc-700 select-none">
              Active in operations
            </label>
          </div>

          <DialogFooter className="mt-4 pt-3 border-t border-zinc-100 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsFormOpen(false)}
              className="h-7.5 text-xs border-zinc-200 text-zinc-700"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={createMutation.isPending || updateMutation.isPending}
              className="h-7.5 text-xs bg-zinc-900 hover:bg-black text-white"
            >
              {createMutation.isPending || updateMutation.isPending
                ? 'Saving...'
                : editingItem
                ? 'Save Changes'
                : `Create ${singularLabel}`}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Pincode Detail & Post Offices Lookup Modal */}
      <Dialog
        open={!!lookupPinModal}
        onOpenChange={(open) => {
          if (!open) setLookupPinModal(null)
        }}
        maxWidth="max-w-xl"
        ariaLabel={`PIN Code ${lookupPinModal || ''} Details`}
      >
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold text-zinc-900 font-mono">
            PIN {lookupPinModal} — Geo & Postal Profile
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Complete relational hierarchy and post offices mapped to this PIN code.
          </DialogDescription>
        </DialogHeader>

        {loadingLookup ? (
          <p className="py-6 text-xs text-zinc-500 text-center">Looking up PIN directory...</p>
        ) : !lookupData ? (
          <p className="py-6 text-xs text-zinc-500 text-center">No PIN details available.</p>
        ) : (
          <div className="space-y-3 mt-3 text-xs">
            {lookupData.pincode_master && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-zinc-50 p-3 rounded-lg border border-zinc-200">
                <div>
                  <span className="text-[10px] text-zinc-500 block">City / District</span>
                  <span className="font-semibold text-zinc-900">
                    {lookupData.pincode_master.resolved_city_name || lookupData.pincode_master.district_name || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-zinc-500 block">State & Code</span>
                  <span className="font-semibold text-zinc-900">
                    {lookupData.pincode_master.resolved_state_name || lookupData.pincode_master.state_name || 'APS'}{' '}
                    {lookupData.pincode_master.state_code ? `(${lookupData.pincode_master.state_code})` : ''}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-zinc-500 block">Zone & Country</span>
                  <span className="font-medium text-zinc-800">
                    {lookupData.pincode_master.zone_name || '—'} · {lookupData.pincode_master.country_name || 'India'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-zinc-500 block">Postal Circle</span>
                  <span className="text-zinc-800">{lookupData.pincode_master.circle_name}</span>
                </div>
                <div>
                  <span className="text-[10px] text-zinc-500 block">Region / Division</span>
                  <span className="text-zinc-800">
                    {[lookupData.pincode_master.region_name, lookupData.pincode_master.division_name]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-zinc-500 block">Centroid GPS</span>
                  {lookupData.pincode_master.latitude && lookupData.pincode_master.longitude ? (
                    <a
                      href={`https://www.google.com/maps?q=${lookupData.pincode_master.latitude},${lookupData.pincode_master.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-[11px] text-blue-700 hover:underline inline-flex items-center gap-1"
                    >
                      {Number(lookupData.pincode_master.latitude).toFixed(4)},{' '}
                      {Number(lookupData.pincode_master.longitude).toFixed(4)}
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  ) : (
                    <span className="text-zinc-400">Unverified</span>
                  )}
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <h3 className="text-xs font-semibold text-zinc-800">
                  Post Offices / Localities ({lookupData.post_offices.length})
                </h3>
              </div>
              <div className="max-h-56 overflow-y-auto border border-zinc-200 rounded-md divide-y divide-zinc-100">
                {lookupData.post_offices.map((po) => (
                  <div key={po.id} className="px-3 py-1.5 flex items-center justify-between gap-2 bg-white">
                    <div>
                      <span className="font-medium text-zinc-900">{po.office_name}</span>
                      <span className="ml-2 text-[10px] font-mono px-1 py-0.2 rounded bg-zinc-100 text-zinc-700">
                        {po.office_type}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded ${
                          po.delivery_status === 'Delivery'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {po.delivery_status}
                      </span>
                      {po.latitude && po.longitude && (
                        <span className="font-mono text-[10px] text-zinc-500">
                          {Number(po.latitude).toFixed(3)}, {Number(po.longitude).toFixed(3)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog
        open={isDeleteOpen}
        onOpenChange={setIsDeleteOpen}
        maxWidth="max-w-sm"
        ariaLabel={`Delete ${singularLabel}`}
      >
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold text-zinc-900">Delete {singularLabel}</DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Are you sure you want to delete{' '}
            <span className="font-semibold text-zinc-800">{deletingItem?.name || 'this record'}</span>? This action
            cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-4 pt-3 border-t border-zinc-100 flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            autoFocus
            onClick={() => setIsDeleteOpen(false)}
            className="h-7.5 text-xs border-zinc-200 text-zinc-700"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={deleteMutation.isPending}
            onClick={() => deletingItem?.id && deleteMutation.mutate(deletingItem.id)}
            className="h-7.5 text-xs bg-red-600 hover:bg-red-700 text-white"
          >
            {deleteMutation.isPending ? 'Deleting...' : 'Confirm Delete'}
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  )
}
