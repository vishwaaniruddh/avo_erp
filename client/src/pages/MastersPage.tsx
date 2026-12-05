import { useState, useMemo } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  MapPin,
  Globe,
  Compass,
  Truck,
  Building,
  Contact,
  Hash,
  Plus,
  Search,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { mastersApi, customerApi } from '@/api/services'
import { useSiteSettingsStore } from '@/store/siteSettingsStore'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { GeoPostalCrudPanel, type GeoEntityType } from '@/components/masters/GeoPostalCrudPanel'
import {
  sanitizePhoneInput,
  isValidPhone,
  getPhoneError,
  isValidHelplinePhone,
  getHelplinePhoneError,
  isValidEmail,
  getEmailError,
} from '@/lib/validation'
import type { CityMaster, CountryMaster, CourierMaster, StateMaster, ZoneMaster, Customer } from '@/types'

type MasterTab =
  | 'cities'
  | 'states'
  | 'zones'
  | 'countries'
  | 'pincodes'
  | 'couriers'
  | 'customers'

interface TabMeta {
  id: MasterTab
  label: string
  singular: string
  group: 'Location' | 'Operations'
  icon: any
  desc: string
}

interface MasterStatCard {
  key: string
  label: string
  value: string
  subtitle?: string
  icon: any
  tone: 'default' | 'active' | 'inactive' | 'accent'
  isPressed?: boolean
  onClick?: () => void
}

const LOCATION_TABS: TabMeta[] = [
  { id: 'cities', label: 'City / District', singular: 'City', group: 'Location', icon: Building, desc: 'Districts & cities with state linkage, postal regions, tiers & centroid coordinates' },
  { id: 'states', label: 'State', singular: 'State', group: 'Location', icon: MapPin, desc: 'States and union territories linked to countries, zones & postal circles' },
  { id: 'zones', label: 'Zone', singular: 'Zone', group: 'Location', icon: Compass, desc: 'Operational zones, regional hubs, linked states & PIN coverage' },
  { id: 'countries', label: 'Country', singular: 'Country', group: 'Location', icon: Globe, desc: 'Country registry, ISO codes, dial prefixes & default currencies' },
  { id: 'pincodes', label: 'Pincodes', singular: 'Pincode', group: 'Location', icon: Hash, desc: '19,500+ indexed 6-digit PIN codes with delivery serviceability & GPS lookup' },
]

const OTHER_TABS: TabMeta[] = [
  { id: 'couriers', label: 'Couriers', singular: 'Courier', group: 'Operations', icon: Truck, desc: 'Logistics partners, contact desk details & live AWB tracking templates' },
  { id: 'customers', label: 'Customer', singular: 'Customer', group: 'Operations', icon: Contact, desc: 'Enterprise client directory, GSTIN/Tax compliance & credit lines' },
]

const ALL_TABS: TabMeta[] = [...LOCATION_TABS, ...OTHER_TABS]
const VALID_TABS: MasterTab[] = ALL_TABS.map((t) => t.id)
const GEO_SERVER_TABS: GeoEntityType[] = ['pincodes']

function suggestCourierCode(name: string): string {
  return name.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12)
}

function formatTrackingUrl(template?: string | null): string | null {
  if (!template) return null
  const trimmed = template.trim()
  if (!/^https?:\/\//i.test(trimmed)) return null
  return trimmed.replace(/\{AWB\}|\{tracking_number\}/gi, 'TEST123456')
}

export function MastersPage() {
  const { entity } = useParams<{ entity?: string }>()
  const queryClient = useQueryClient()
  const siteSettings = useSiteSettingsStore((s) => s.settings)
  const sym = siteSettings.currency_symbol || '₹'
  const loc = siteSettings.currency_locale || 'en-IN'

  const activeTab: MasterTab =
    entity && VALID_TABS.includes(entity as MasterTab) ? (entity as MasterTab) : 'cities'

  const activeTabMeta = ALL_TABS.find((t) => t.id === activeTab) || ALL_TABS[0]
  const isLocationGroup = activeTabMeta.group === 'Location'
  const isServerGeoTab = GEO_SERVER_TABS.includes(activeTab as GeoEntityType)

  const [geoCreateSignal, setGeoCreateSignal] = useState(0)

  // Filter states for client-side masters
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'inactive'>('ALL')
  const [countryFilter, setCountryFilter] = useState<string>('ALL')
  const [stateFilter, setStateFilter] = useState<string>('ALL')
  const [zoneFilter, setZoneFilter] = useState<string>('ALL')
  const [tierFilter, setTierFilter] = useState<string>('ALL')
  const [cityPage, setCityPage] = useState(1)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const [prevTab, setPrevTab] = useState<MasterTab>(activeTab)
  if (prevTab !== activeTab) {
    setPrevTab(activeTab)
    setSearch('')
    setStatusFilter('ALL')
    setCountryFilter('ALL')
    setStateFilter('ALL')
    setZoneFilter('ALL')
    setTierFilter('ALL')
    setCityPage(1)
  }

  // Modals
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)
  const [deletingItem, setDeletingItem] = useState<any | null>(null)
  const [editingItem, setEditingItem] = useState<any | null>(null)

  // Customer fields + quick PIN lookup helper
  const [customerName, setCustomerName] = useState('')
  const [customerCompany, setCustomerCompany] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [customerTaxNumber, setCustomerTaxNumber] = useState('')
  const [customerCreditLimit, setCustomerCreditLimit] = useState('500000')
  const [customerAddress, setCustomerAddress] = useState('')
  const [custPinQuery, setCustPinQuery] = useState('')
  const [customerZoneId, setCustomerZoneId] = useState('')
  const [customerStateId, setCustomerStateId] = useState('')
  const [customerCityId, setCustomerCityId] = useState('')
  const [custPinNote, setCustPinNote] = useState<string | null>(null)
  const [isLookingUpPin, setIsLookingUpPin] = useState(false)

  // Country fields
  const [countryName, setCountryName] = useState('')
  const [countryCode, setCountryCode] = useState('')
  const [countryPhoneCode, setCountryPhoneCode] = useState('')
  const [countryCurrency, setCountryCurrency] = useState('')

  // State fields
  const [stateName, setStateName] = useState('')
  const [stateCode, setStateCode] = useState('')
  const [stateCountryId, setStateCountryId] = useState<number>(0)
  const [stateZoneId, setStateZoneId] = useState<string>('')
  const [statePostalCircle, setStatePostalCircle] = useState('')

  // City fields
  const [cityName, setCityName] = useState('')
  const [cityPincode, setCityPincode] = useState('')
  const [cityCountryId, setCityCountryId] = useState<number>(0)
  const [cityStateId, setCityStateId] = useState<number>(0)
  const [cityTier, setCityTier] = useState('Tier-2')
  const [cityRegion, setCityRegion] = useState('')
  const [cityLat, setCityLat] = useState('')
  const [cityLon, setCityLon] = useState('')

  // Zone fields
  const [zoneCode, setZoneCode] = useState('')
  const [zoneName, setZoneName] = useState('')
  const [zoneRegionalHub, setZoneRegionalHub] = useState('')
  const [zoneDesc, setZoneDesc] = useState('')

  // Courier fields
  const [courierName, setCourierName] = useState('')
  const [courierCode, setCourierCode] = useState('')
  const [courierCodeTouched, setCourierCodeTouched] = useState(false)
  const [courierContactPerson, setCourierContactPerson] = useState('')
  const [courierContact, setCourierContact] = useState('')
  const [courierEmail, setCourierEmail] = useState('')
  const [courierTracking, setCourierTracking] = useState('')

  const [isActive, setIsActive] = useState(true)

  // Queries (shared reference lookups needed across Location + Customer)
  const { data: rawCustomers, isLoading: loadingCustomers } = useQuery({
    queryKey: ['masters-customers'],
    queryFn: () => customerApi.getAll({ all: true }),
    enabled: activeTab === 'customers',
  })

  const customers: Customer[] = useMemo(() => {
    if (!rawCustomers) return []
    if (Array.isArray(rawCustomers)) return rawCustomers
    return (rawCustomers as any).data || []
  }, [rawCustomers])

  const { data: countries = [], isLoading: loadingCountries } = useQuery({
    queryKey: ['masters-countries'],
    queryFn: () => mastersApi.getCountries(),
  })

  const { data: states = [], isLoading: loadingStates } = useQuery({
    queryKey: ['masters-states'],
    queryFn: () => mastersApi.getStates(),
  })

  const { data: cities = [], isLoading: loadingCities } = useQuery({
    queryKey: ['masters-cities'],
    queryFn: () => mastersApi.getCities(),
  })

  const { data: zones = [], isLoading: loadingZones } = useQuery({
    queryKey: ['masters-zones'],
    queryFn: () => mastersApi.getZones(),
  })

  const { data: couriers = [], isLoading: loadingCouriers } = useQuery({
    queryKey: ['masters-couriers'],
    queryFn: () => mastersApi.getCouriers(),
  })

  const invalidateMasterQueries = (tab: MasterTab) => {
    queryClient.invalidateQueries({ queryKey: [`masters-${tab}`] })
    if (tab === 'countries') {
      queryClient.invalidateQueries({ queryKey: ['masters-states'] })
      queryClient.invalidateQueries({ queryKey: ['masters-cities'] })
    } else if (tab === 'states' || tab === 'zones') {
      queryClient.invalidateQueries({ queryKey: ['masters-states'] })
      queryClient.invalidateQueries({ queryKey: ['masters-cities'] })
    } else if (tab === 'customers') {
      queryClient.invalidateQueries({ queryKey: ['customers'] })
    }
  }

  // Mutations
  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      switch (activeTab) {
        case 'customers':
          return customerApi.create(data)
        case 'countries':
          return mastersApi.createCountry(data)
        case 'states':
          return mastersApi.createState(data)
        case 'cities':
          return mastersApi.createCity(data)
        case 'zones':
          return mastersApi.createZone(data)
        case 'couriers':
          return mastersApi.createCourier(data)
        default:
          throw new Error('Unsupported entity')
      }
    },
    onSuccess: () => {
      invalidateMasterQueries(activeTab)
      setIsFormOpen(false)
      setFeedback({
        type: 'success',
        message: `${activeTabMeta.singular} created successfully.`,
      })
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: err.response?.data?.message || err.message || 'Operation failed.' })
    },
  })

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: any }) => {
      switch (activeTab) {
        case 'customers':
          return customerApi.update(id, data)
        case 'countries':
          return mastersApi.updateCountry(id, data)
        case 'states':
          return mastersApi.updateState(id, data)
        case 'cities':
          return mastersApi.updateCity(id, data)
        case 'zones':
          return mastersApi.updateZone(id, data)
        case 'couriers':
          return mastersApi.updateCourier(id, data)
        default:
          throw new Error('Unsupported entity')
      }
    },
    onSuccess: () => {
      invalidateMasterQueries(activeTab)
      setIsFormOpen(false)
      setFeedback({
        type: 'success',
        message: `${activeTabMeta.singular} updated successfully.`,
      })
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: err.response?.data?.message || err.message || 'Operation failed.' })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      switch (activeTab) {
        case 'customers':
          return customerApi.delete(id)
        case 'countries':
          return mastersApi.deleteCountry(id)
        case 'states':
          return mastersApi.deleteState(id)
        case 'cities':
          return mastersApi.deleteCity(id)
        case 'zones':
          return mastersApi.deleteZone(id)
        case 'couriers':
          return mastersApi.deleteCourier(id)
        default:
          throw new Error('Unsupported entity')
      }
    },
    onSuccess: () => {
      invalidateMasterQueries(activeTab)
      setIsDeleteOpen(false)
      setDeletingItem(null)
      setFeedback({
        type: 'success',
        message: `${activeTabMeta.singular} deleted successfully.`,
      })
    },
    onError: (err: any) => {
      setIsDeleteOpen(false)
      setFeedback({ type: 'error', message: err.response?.data?.message || err.message || 'Deletion failed.' })
    },
  })

  const defaultCountryId = useMemo(() => {
    const india = countries.find((c) => c.code === 'IN' || c.name.toLowerCase() === 'india')
    return india?.id || countries[0]?.id || 0
  }, [countries])

  const modalStatesForCity = useMemo(() => {
    if (!cityCountryId) return states
    return states.filter((s) => Number(s.country_id) === Number(cityCountryId))
  }, [states, cityCountryId])

  const filterStatesForCityTable = useMemo(() => {
    if (countryFilter === 'ALL') return states
    return states.filter((s) => String(s.country_id) === countryFilter)
  }, [states, countryFilter])

  // Open Form (Create)
  const handleOpenCreate = () => {
    if (isServerGeoTab) {
      setGeoCreateSignal((s) => s + 1)
      return
    }
    setEditingItem(null)
    setIsActive(true)
    setFeedback(null)

    if (activeTab === 'customers') {
      setCustomerName('')
      setCustomerCompany('')
      setCustomerEmail('')
      setCustomerPhone('')
      setCustomerTaxNumber('')
      setCustomerCreditLimit('500000')
      setCustomerAddress('')
      setCustPinQuery('')
      setCustomerZoneId('')
      setCustomerStateId('')
      setCustomerCityId('')
      setCustPinNote(null)
    } else if (activeTab === 'countries') {
      setCountryName('')
      setCountryCode('')
      setCountryPhoneCode('+91')
      setCountryCurrency('INR')
    } else if (activeTab === 'states') {
      const targetCountry = countryFilter !== 'ALL' ? Number(countryFilter) : defaultCountryId
      setStateName('')
      setStateCode('')
      setStateCountryId(targetCountry)
      setStateZoneId(zoneFilter !== 'ALL' ? zoneFilter : '')
      setStatePostalCircle('')
    } else if (activeTab === 'cities') {
      const targetCountry = countryFilter !== 'ALL' ? Number(countryFilter) : defaultCountryId
      const matchingStates = targetCountry
        ? states.filter((s) => Number(s.country_id) === targetCountry)
        : states
      const targetState =
        stateFilter !== 'ALL'
          ? Number(stateFilter)
          : matchingStates[0]?.id || states[0]?.id || 0
      setCityName('')
      setCityPincode('')
      setCityCountryId(targetCountry)
      setCityStateId(targetState)
      setCityTier('Tier-2')
      setCityRegion('')
      setCityLat('')
      setCityLon('')
    } else if (activeTab === 'zones') {
      setZoneCode('')
      setZoneName('')
      setZoneRegionalHub('')
      setZoneDesc('')
    } else if (activeTab === 'couriers') {
      setCourierName('')
      setCourierCode('')
      setCourierCodeTouched(false)
      setCourierContactPerson('')
      setCourierContact('')
      setCourierEmail('')
      setCourierTracking('')
    }
    setIsFormOpen(true)
  }

  // Open Form (Edit)
  const handleOpenEdit = (item: any) => {
    setEditingItem(item)
    setIsActive(Boolean(item.is_active))
    setFeedback(null)

    if (activeTab === 'customers') {
      setCustomerName(item.name || '')
      setCustomerCompany(item.company || '')
      setCustomerEmail(item.email || '')
      setCustomerPhone(item.phone || '')
      setCustomerTaxNumber(item.tax_number || '')
      setCustomerCreditLimit(String(item.credit_limit ?? 0))
      setCustomerAddress(item.address || '')
      setCustPinQuery(item.pincode || '')
      setCustomerZoneId(item.zone_id ? String(item.zone_id) : '')
      setCustomerStateId(item.state_id ? String(item.state_id) : '')
      setCustomerCityId(item.city_id ? String(item.city_id) : '')
      setCustPinNote(null)
    } else if (activeTab === 'countries') {
      setCountryName(item.name || '')
      setCountryCode(item.code || '')
      setCountryPhoneCode(item.phone_code || '')
      setCountryCurrency(item.currency || '')
    } else if (activeTab === 'states') {
      setStateName(item.name || '')
      setStateCode(item.code || '')
      setStateCountryId(Number(item.country_id) || defaultCountryId)
      setStateZoneId(item.zone_id ? String(item.zone_id) : '')
      setStatePostalCircle(item.postal_circle || '')
    } else if (activeTab === 'cities') {
      const linkedState = states.find((s) => Number(s.id) === Number(item.state_id))
      setCityName(item.name || '')
      setCityPincode(item.pincode || '')
      setCityCountryId(Number(item.country_id || linkedState?.country_id || defaultCountryId))
      setCityStateId(Number(item.state_id))
      setCityTier(item.tier || 'Tier-2')
      setCityRegion(item.postal_region || '')
      setCityLat(item.latitude !== null && item.latitude !== undefined ? String(item.latitude) : '')
      setCityLon(item.longitude !== null && item.longitude !== undefined ? String(item.longitude) : '')
    } else if (activeTab === 'zones') {
      setZoneCode(item.code || '')
      setZoneName(item.name || '')
      setZoneRegionalHub(item.regional_hub || '')
      setZoneDesc(item.description || '')
    } else if (activeTab === 'couriers') {
      setCourierName(item.name || '')
      setCourierCode(item.code || suggestCourierCode(item.name || ''))
      setCourierCodeTouched(true)
      setCourierContactPerson(item.contact_person || '')
      setCourierContact(item.contact_number || item.contact_phone || '')
      setCourierEmail(item.contact_email || '')
      setCourierTracking(item.tracking_url_template || '')
    }
    setIsFormOpen(true)
  }

  const handleLookupCustomerPin = async () => {
    const pin = custPinQuery.trim()
    if (!/^[0-9]{6}$/.test(pin)) {
      setCustPinNote('Enter a 6-digit India PIN code to auto-fill.')
      return
    }
    setIsLookingUpPin(true)
    setCustPinNote(null)
    try {
      const res = await mastersApi.lookupPincode(pin)
      const pm = res?.pincode_master
      if (!pm) {
        setCustPinNote(`No record found for PIN ${pin}.`)
        return
      }
      const locParts = [
        pm.primary_office || res.post_offices?.[0]?.office_name,
        pm.resolved_city_name || pm.district_name,
        pm.resolved_state_name || pm.state_name,
        `${pm.country_name || 'India'} - ${pm.pincode}`,
      ].filter(Boolean)
      const composed = locParts.join(', ')
      if (pm.zone_id) setCustomerZoneId(String(pm.zone_id))
      if (pm.state_id) setCustomerStateId(String(pm.state_id))
      if (pm.city_id) setCustomerCityId(String(pm.city_id))
      setCustomerAddress((prev) => (prev.trim() ? `${prev.trim().replace(/,\s*$/, '')}, ${composed}` : composed))
      setCustPinNote(
        `Resolved: ${pm.resolved_city_name || pm.district_name || '—'}, ${pm.resolved_state_name || pm.state_name || '—'} (${pm.zone_name || pm.circle_name}) · ${res.post_offices.length} post office(s)`
      )
    } catch {
      setCustPinNote(`PIN ${pin} was not found in Pincode Master.`)
    } finally {
      setIsLookingUpPin(false)
    }
  }

  const handleToggleStatus = (item: any) => {
    updateMutation.mutate({
      id: item.id,
      data: { is_active: item.is_active ? 0 : 1 },
    })
  }

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault()
    let payload: any = { is_active: isActive ? 1 : 0 }

    if (activeTab === 'customers') {
      if (!customerName.trim() || !customerEmail.trim()) {
        setFeedback({ type: 'error', message: 'Customer Name and Email are required.' })
        return
      }
      if (!isValidEmail(customerEmail)) {
        setFeedback({ type: 'error', message: 'Please enter a valid customer email address.' })
        return
      }
      if (customerPhone.trim() && !isValidPhone(customerPhone)) {
        setFeedback({ type: 'error', message: 'Please enter a valid 10-15 digit phone number.' })
        return
      }
      payload = {
        name: customerName.trim(),
        company: customerCompany.trim() || null,
        email: customerEmail.trim(),
        phone: customerPhone.trim() || null,
        tax_number: customerTaxNumber.trim().toUpperCase() || null,
        credit_limit: parseFloat(customerCreditLimit) || 0,
        address: customerAddress.trim() || null,
        pincode: custPinQuery.trim() || null,
        zone_id: customerZoneId ? Number(customerZoneId) : null,
        state_id: customerStateId ? Number(customerStateId) : null,
        city_id: customerCityId ? Number(customerCityId) : null,
      }
    } else if (activeTab === 'countries') {
      if (!countryName.trim() || !countryCode.trim()) {
        setFeedback({ type: 'error', message: 'Country Name and ISO Code are required.' })
        return
      }
      payload = {
        ...payload,
        name: countryName.trim(),
        code: countryCode.trim().toUpperCase(),
        phone_code: countryPhoneCode.trim(),
        currency: countryCurrency.trim().toUpperCase() || 'INR',
      }
    } else if (activeTab === 'states') {
      if (!stateName.trim() || !stateCountryId) {
        setFeedback({ type: 'error', message: 'State Name and Country are required.' })
        return
      }
      payload = {
        ...payload,
        name: stateName.trim(),
        code: stateCode.trim().toUpperCase() || null,
        country_id: Number(stateCountryId),
        zone_id: stateZoneId ? Number(stateZoneId) : null,
        postal_circle: statePostalCircle.trim() || null,
      }
    } else if (activeTab === 'cities') {
      if (!cityName.trim() || !cityStateId) {
        setFeedback({ type: 'error', message: 'City Name and State are required.' })
        return
      }
      payload = {
        ...payload,
        name: cityName.trim(),
        pincode: cityPincode.trim() || null,
        state_id: Number(cityStateId),
        tier: cityTier || 'Tier-2',
        postal_region: cityRegion.trim() || null,
        latitude: cityLat.trim() || null,
        longitude: cityLon.trim() || null,
      }
    } else if (activeTab === 'zones') {
      if (!zoneCode.trim() || !zoneName.trim()) {
        setFeedback({ type: 'error', message: 'Zone Code and Zone Name are required.' })
        return
      }
      payload = {
        ...payload,
        code: zoneCode.trim().toUpperCase(),
        name: zoneName.trim(),
        regional_hub: zoneRegionalHub.trim() || null,
        description: zoneDesc.trim() || null,
      }
    } else if (activeTab === 'couriers') {
      const resolvedCode = (courierCode.trim() || suggestCourierCode(courierName)).toUpperCase()
      if (!courierName.trim() || !resolvedCode) {
        setFeedback({ type: 'error', message: 'Courier Partner Name and Code are required.' })
        return
      }
      if (courierContact.trim() && !isValidHelplinePhone(courierContact)) {
        setFeedback({ type: 'error', message: getHelplinePhoneError(courierContact, false) || 'Invalid helpline number.' })
        return
      }
      if (courierEmail.trim() && !isValidEmail(courierEmail)) {
        setFeedback({ type: 'error', message: getEmailError(courierEmail, false) || 'Invalid contact email.' })
        return
      }
      if (courierTracking.trim() && !/^https?:\/\//i.test(courierTracking.trim())) {
        setFeedback({ type: 'error', message: 'Tracking URL template must start with http:// or https://' })
        return
      }
      payload = {
        ...payload,
        name: courierName.trim(),
        code: resolvedCode,
        contact_person: courierContactPerson.trim() || null,
        contact_number: courierContact.trim() || null,
        contact_email: courierEmail.trim() || null,
        tracking_url_template: courierTracking.trim() || null,
      }
    }

    if (editingItem) {
      updateMutation.mutate({ id: editingItem.id, data: payload })
    } else {
      createMutation.mutate(payload)
    }
  }

  // Filtered client-side master items
  const currentItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    const matchesStatus = (item: any) => {
      if (statusFilter === 'ALL' || activeTab === 'customers') return true
      return statusFilter === 'active' ? Boolean(item.is_active) : !item.is_active
    }

    switch (activeTab) {
      case 'cities':
        return cities.filter((c: CityMaster) => {
          if (!matchesStatus(c)) return false
          const itemCountryId =
            c.country_id ?? states.find((s) => Number(s.id) === Number(c.state_id))?.country_id
          if (countryFilter !== 'ALL' && String(itemCountryId || '') !== countryFilter) return false
          if (stateFilter !== 'ALL' && String(c.state_id) !== stateFilter) return false
          if (zoneFilter !== 'ALL' && String(c.zone_id || '') !== zoneFilter) return false
          if (tierFilter !== 'ALL' && (c.tier || 'Tier-2') !== tierFilter) return false
          if (!q) return true
          return (
            c.name.toLowerCase().includes(q) ||
            (c.state_name && c.state_name.toLowerCase().includes(q)) ||
            (c.country_name && c.country_name.toLowerCase().includes(q)) ||
            (c.postal_region && c.postal_region.toLowerCase().includes(q)) ||
            (c.pincode && c.pincode.toLowerCase().includes(q)) ||
            (c.tier && c.tier.toLowerCase().includes(q))
          )
        })
      case 'states':
        return states.filter((s: StateMaster) => {
          if (!matchesStatus(s)) return false
          if (countryFilter !== 'ALL' && String(s.country_id) !== countryFilter) return false
          if (zoneFilter !== 'ALL' && String(s.zone_id || '') !== zoneFilter) return false
          if (!q) return true
          return (
            s.name.toLowerCase().includes(q) ||
            (s.code && s.code.toLowerCase().includes(q)) ||
            (s.country_name && s.country_name.toLowerCase().includes(q)) ||
            (s.zone_name && s.zone_name.toLowerCase().includes(q)) ||
            (s.postal_circle && s.postal_circle.toLowerCase().includes(q))
          )
        })
      case 'zones':
        return zones.filter((z: ZoneMaster) => {
          if (!matchesStatus(z)) return false
          if (!q) return true
          return (
            z.name.toLowerCase().includes(q) ||
            z.code.toLowerCase().includes(q) ||
            (z.regional_hub && z.regional_hub.toLowerCase().includes(q)) ||
            (z.description && z.description.toLowerCase().includes(q))
          )
        })
      case 'countries':
        return countries.filter((c: CountryMaster) => {
          if (!matchesStatus(c)) return false
          if (!q) return true
          return (
            c.name.toLowerCase().includes(q) ||
            c.code.toLowerCase().includes(q) ||
            (c.phone_code && c.phone_code.toLowerCase().includes(q)) ||
            (c.currency && c.currency.toLowerCase().includes(q))
          )
        })
      case 'couriers':
        return couriers.filter((cr: CourierMaster) => {
          if (!matchesStatus(cr)) return false
          if (!q) return true
          return (
            cr.name.toLowerCase().includes(q) ||
            (cr.code && cr.code.toLowerCase().includes(q)) ||
            (cr.contact_person && cr.contact_person.toLowerCase().includes(q)) ||
            (cr.contact_number && cr.contact_number.toLowerCase().includes(q)) ||
            (cr.contact_email && cr.contact_email.toLowerCase().includes(q))
          )
        })
      case 'customers':
        return customers.filter((c: Customer) => {
          if (!q) return true
          return (
            c.name.toLowerCase().includes(q) ||
            (c.company && c.company.toLowerCase().includes(q)) ||
            (c.email && c.email.toLowerCase().includes(q)) ||
            (c.phone && c.phone.includes(q)) ||
            (c.tax_number && c.tax_number.toLowerCase().includes(q))
          )
        })
      default:
        return []
    }
  }, [activeTab, search, statusFilter, countryFilter, stateFilter, zoneFilter, tierFilter, cities, states, zones, countries, couriers, customers])

  // Client pagination for 754+ Cities/Districts so rendering stays snappy
  const CITY_PAGE_SIZE = 50
  const cityTotalPages = Math.max(1, Math.ceil(currentItems.length / CITY_PAGE_SIZE))
  const safeCityPage = Math.min(cityPage, cityTotalPages)
  const displayedItems = useMemo(() => {
    if (activeTab !== 'cities') return currentItems
    const start = (safeCityPage - 1) * CITY_PAGE_SIZE
    return currentItems.slice(start, start + CITY_PAGE_SIZE)
  }, [activeTab, currentItems, safeCityPage])

  const hasActiveFilters =
    search.trim() !== '' ||
    statusFilter !== 'ALL' ||
    countryFilter !== 'ALL' ||
    stateFilter !== 'ALL' ||
    zoneFilter !== 'ALL' ||
    tierFilter !== 'ALL'

  const resetFilters = () => {
    setSearch('')
    setStatusFilter('ALL')
    setCountryFilter('ALL')
    setStateFilter('ALL')
    setZoneFilter('ALL')
    setTierFilter('ALL')
    setCityPage(1)
  }

  const isLoading =
    activeTab === 'cities'
      ? loadingCities
      : activeTab === 'states'
      ? loadingStates
      : activeTab === 'zones'
      ? loadingZones
      : activeTab === 'countries'
      ? loadingCountries
      : activeTab === 'couriers'
      ? loadingCouriers
      : loadingCustomers

  const statsCards = useMemo<MasterStatCard[]>(() => {
    const activeInactiveFor = (items: { is_active?: number | boolean }[]) => {
      const active = items.filter((item) => Boolean(item.is_active)).length
      return { total: items.length, active, inactive: items.length - active }
    }

    const statusCards = (
      title: string,
      subtitle: string,
      items: { is_active?: number | boolean }[],
      IconComponent: any
    ) => {
      const { total, active, inactive } = activeInactiveFor(items)
      return [
        {
          key: 'total',
          label: title,
          value: total.toLocaleString('en-IN'),
          subtitle,
          icon: IconComponent,
          tone: 'default' as const,
          isPressed: statusFilter === 'ALL' && (activeTab !== 'cities' || tierFilter === 'ALL'),
          onClick: () => {
            setStatusFilter('ALL')
            setTierFilter('ALL')
            setCityPage(1)
          },
        },
        {
          key: 'active',
          label: 'Active',
          value: active.toLocaleString('en-IN'),
          subtitle: 'Click to filter active',
          icon: CheckCircle2,
          tone: 'active' as const,
          isPressed: statusFilter === 'active',
          onClick: () => {
            setStatusFilter((prev) => (prev === 'active' ? 'ALL' : 'active'))
            setCityPage(1)
          },
        },
        {
          key: 'inactive',
          label: 'Inactive',
          value: inactive.toLocaleString('en-IN'),
          subtitle: 'Click to filter inactive',
          icon: XCircle,
          tone: 'inactive' as const,
          isPressed: statusFilter === 'inactive',
          onClick: () => {
            setStatusFilter((prev) => (prev === 'inactive' ? 'ALL' : 'inactive'))
            setCityPage(1)
          },
        },
      ]
    }

    switch (activeTab) {
      case 'cities': {
        const statesCovered = new Set(cities.map((c) => c.state_id)).size
        const tier1Count = cities.filter((c) => (c.tier || 'Tier-2') === 'Tier-1').length
        const gpsCount = cities.filter(
          (c) => c.latitude !== null && c.latitude !== undefined && c.latitude !== ''
        ).length
        return [
          ...statusCards('Total Cities', `Across ${statesCovered} state(s)`, cities, Building),
          {
            key: 'tier1',
            label: 'Tier-1 Hubs',
            value: tier1Count.toLocaleString('en-IN'),
            subtitle: `${gpsCount.toLocaleString('en-IN')} with GPS coordinates`,
            icon: MapPin,
            tone: 'accent' as const,
            isPressed: tierFilter === 'Tier-1',
            onClick: () => {
              setTierFilter((prev) => (prev === 'Tier-1' ? 'ALL' : 'Tier-1'))
              setCityPage(1)
            },
          },
        ]
      }
      case 'states': {
        const linkedZones = new Set(states.map((s) => s.zone_id).filter(Boolean)).size
        const mappedCount = states.filter((s) => Boolean(s.zone_id)).length
        const circlesCount = new Set(states.map((s) => s.postal_circle).filter(Boolean)).size
        return [
          ...statusCards('Total States & UTs', `Across ${countries.length} country record(s)`, states, MapPin),
          {
            key: 'zones-linked',
            label: 'Zones Covered',
            value: linkedZones.toLocaleString('en-IN'),
            subtitle: `${mappedCount}/${states.length} mapped · ${circlesCount} circles`,
            icon: Compass,
            tone: 'accent' as const,
          },
        ]
      }
      case 'zones': {
        const totalStatesMapped = zones.reduce((sum, z) => sum + Number(z.state_count || 0), 0)
        const totalPinsMapped = zones.reduce((sum, z) => sum + Number(z.pincode_count || 0), 0)
        return [
          ...statusCards('Total Zones', 'Regional operating divisions', zones, Compass),
          {
            key: 'coverage',
            label: 'States Covered',
            value: totalStatesMapped.toLocaleString('en-IN'),
            subtitle: `${totalPinsMapped.toLocaleString('en-IN')} PIN codes mapped`,
            icon: Hash,
            tone: 'accent' as const,
          },
        ]
      }
      case 'countries': {
        const currencies = Array.from(
          new Set(countries.map((c) => (c.currency || '').trim().toUpperCase()).filter(Boolean))
        )
        return [
          ...statusCards('Total Countries', 'Registered sovereign territories', countries, Globe),
          {
            key: 'currencies',
            label: 'Currencies',
            value: currencies.length.toLocaleString('en-IN'),
            subtitle: currencies.slice(0, 4).join(', ') || 'None configured',
            icon: Sparkles,
            tone: 'accent' as const,
          },
        ]
      }
      case 'couriers': {
        const trackingReady = couriers.filter((c) => Boolean(c.tracking_url_template?.trim())).length
        return [
          ...statusCards('Total Couriers', 'Registered logistics partners', couriers, Truck),
          {
            key: 'tracking',
            label: 'Live AWB Tracking',
            value: trackingReady.toLocaleString('en-IN'),
            subtitle: `${couriers.length - trackingReady} without tracking URL`,
            icon: ExternalLink,
            tone: 'accent' as const,
          },
        ]
      }
      case 'customers': {
        const geoTagged = customers.filter((c) => Boolean(c.city_id || c.pincode)).length
        const totalCredit = customers.reduce((sum, c) => sum + Number(c.credit_limit || 0), 0)
        const totalOutstanding = customers.reduce((sum, c) => sum + Number(c.outstanding_balance || 0), 0)
        const dueCount = customers.filter((c) => Number(c.outstanding_balance || 0) > 0).length
        return [
          {
            key: 'total',
            label: 'Active Customers',
            value: customers.length.toLocaleString('en-IN'),
            subtitle: 'Scoped to your access territory',
            icon: Contact,
            tone: 'active' as const,
          },
          {
            key: 'geo',
            label: 'Geo-Tagged',
            value: geoTagged.toLocaleString('en-IN'),
            subtitle: `${Math.max(0, customers.length - geoTagged)} missing PIN / City`,
            icon: MapPin,
            tone: 'default' as const,
          },
          {
            key: 'credit',
            label: 'Credit Limit',
            value: `${sym}${totalCredit.toLocaleString(loc)}`,
            subtitle: 'Combined credit exposure',
            icon: CheckCircle2,
            tone: 'accent' as const,
          },
          {
            key: 'outstanding',
            label: 'Outstanding Due',
            value: `${sym}${totalOutstanding.toLocaleString(loc)}`,
            subtitle: `${dueCount} account(s) with balance`,
            icon: AlertCircle,
            tone: 'inactive' as const,
          },
        ]
      }
      default:
        return []
    }
  }, [activeTab, statusFilter, tierFilter, cities, states, zones, countries, couriers, customers, loc, sym])

  const isCourierValidationInvalid =
    activeTab === 'couriers' &&
    ((courierContact.trim() !== '' && !isValidHelplinePhone(courierContact)) ||
      (courierEmail.trim() !== '' && !isValidEmail(courierEmail)))

  const isCustomerValidationInvalid =
    activeTab === 'customers' &&
    ((customerPhone.trim() !== '' && !isValidPhone(customerPhone)) ||
      (customerEmail.trim() !== '' && !isValidEmail(customerEmail)))

  return (
    <div className="space-y-4">
      {/* Header + Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-3.5 px-4 rounded-lg border border-zinc-200 shadow-2xs">
        <div>
          <nav aria-label="Breadcrumbs" className="mb-1">
            <ol className="flex flex-wrap items-center gap-1 text-[11px] text-zinc-500 list-none p-0 m-0">
              <li>
                <Link to="/masters/cities" className="hover:text-zinc-900 hover:underline">
                  Masters
                </Link>
              </li>
              {isLocationGroup && (
                <li className="flex items-center gap-1">
                  <ChevronRight className="w-3 h-3 text-zinc-400" aria-hidden="true" />
                  <Link to="/masters/cities" className="hover:text-zinc-900 hover:underline">
                    Location
                  </Link>
                </li>
              )}
              <li className="flex items-center gap-1">
                <ChevronRight className="w-3 h-3 text-zinc-400" aria-hidden="true" />
                <Link
                  to={`/masters/${activeTab}`}
                  aria-current="page"
                  className="font-semibold text-zinc-800 hover:underline"
                >
                  {activeTabMeta.label}
                </Link>
              </li>
            </ol>
          </nav>
          <h1 className="text-sm font-semibold tracking-tight text-zinc-900">{activeTabMeta.label} Master</h1>
          <p className="text-[11px] text-zinc-500 mt-0.5">{activeTabMeta.desc}</p>
        </div>
        <Button onClick={handleOpenCreate} className="h-8 px-3 text-xs bg-zinc-900 hover:bg-black text-white shrink-0">
          <Plus className="w-3.5 h-3.5 mr-1.5" />
          Add {activeTabMeta.singular}
        </Button>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
          className={`flex items-center justify-between p-2.5 px-3 rounded-lg border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-700'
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
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notification"
            className="text-zinc-500 hover:text-zinc-800 font-bold ml-2 px-1 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {/* Server-Paginated Pincodes Master (renders its own KPI stats cards + filters) */}
      {isServerGeoTab ? (
        <GeoPostalCrudPanel
          entity={activeTab as GeoEntityType}
          countries={countries}
          states={states}
          cities={cities}
          zones={zones}
          createSignal={geoCreateSignal}
          onFeedback={setFeedback}
        />
      ) : (
        <>
          {/* Page-Specific KPI Stats Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {statsCards.map((card) => {
              const Icon = card.icon
              const iconBoxClass =
                card.tone === 'active'
                  ? 'bg-emerald-50 text-emerald-700'
                  : card.tone === 'inactive'
                  ? 'bg-amber-50 text-amber-700'
                  : card.tone === 'accent'
                  ? 'bg-blue-50 text-blue-700'
                  : 'bg-zinc-100 text-zinc-700'
              const valueClass =
                card.tone === 'active'
                  ? 'text-emerald-700'
                  : card.tone === 'inactive'
                  ? 'text-amber-700'
                  : 'text-zinc-900'
              const activeBorderClass = card.isPressed
                ? card.tone === 'active'
                  ? 'border-emerald-700 ring-1 ring-emerald-700'
                  : card.tone === 'inactive'
                  ? 'border-amber-700 ring-1 ring-amber-700'
                  : card.tone === 'accent'
                  ? 'border-blue-700 ring-1 ring-blue-700'
                  : 'border-zinc-900 ring-1 ring-zinc-900'
                : 'border-zinc-200 hover:border-zinc-300'

              const body = (
                <>
                  <div className="min-w-0">
                    <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider truncate">
                      {card.label}
                    </p>
                    <p className={`text-lg font-bold leading-tight mt-0.5 font-mono truncate ${valueClass}`}>
                      {card.value}
                    </p>
                    {card.subtitle && (
                      <p className="text-[10px] text-zinc-500 mt-0.5 truncate">{card.subtitle}</p>
                    )}
                  </div>
                  <div className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 ${iconBoxClass}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                </>
              )

              return card.onClick ? (
                <button
                  key={card.key}
                  type="button"
                  onClick={card.onClick}
                  aria-pressed={card.isPressed}
                  className={`text-left bg-white p-3 px-3.5 rounded-lg border flex items-center justify-between shadow-2xs transition-colors cursor-pointer ${activeBorderClass}`}
                >
                  {body}
                </button>
              ) : (
                <div
                  key={card.key}
                  className="bg-white p-3 px-3.5 rounded-lg border border-zinc-200 flex items-center justify-between shadow-2xs"
                >
                  {body}
                </div>
              )
            })}
          </div>

          {/* Search & Filter Toolbar */}
          <Card className="border-zinc-200 shadow-2xs">
            <CardContent className="p-3">
              <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-zinc-400" />
                  <Input
                    type="text"
                    aria-label={`Search ${activeTabMeta.label} records`}
                    placeholder={`Search ${activeTabMeta.label.toLowerCase()} by name, code, or details...`}
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value)
                      setCityPage(1)
                    }}
                    className="h-8 pl-8 text-xs bg-zinc-50/50 border-zinc-200 focus:bg-white"
                  />
                </div>

                {(activeTab === 'states' || activeTab === 'cities') && (
                  <>
                    <select
                      aria-label="Filter by country"
                      value={countryFilter}
                      onChange={(e) => {
                        setCountryFilter(e.target.value)
                        setStateFilter('ALL')
                        setCityPage(1)
                      }}
                      className="h-8 px-2.5 text-xs bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-700"
                    >
                      <option value="ALL">All Countries</option>
                      {countries.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Filter by zone"
                      value={zoneFilter}
                      onChange={(e) => {
                        setZoneFilter(e.target.value)
                        setCityPage(1)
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
                  </>
                )}

                {activeTab === 'cities' && (
                  <>
                    <select
                      aria-label="Filter by state"
                      value={stateFilter}
                      onChange={(e) => {
                        setStateFilter(e.target.value)
                        setCityPage(1)
                      }}
                      className="h-8 px-2.5 text-xs bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-700 max-w-[190px]"
                    >
                      <option value="ALL">All States</option>
                      {filterStatesForCityTable.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Filter by city tier"
                      value={tierFilter}
                      onChange={(e) => {
                        setTierFilter(e.target.value)
                        setCityPage(1)
                      }}
                      className="h-8 px-2.5 text-xs bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-700"
                    >
                      <option value="ALL">All Tiers</option>
                      <option value="Tier-1">Tier-1</option>
                      <option value="Tier-2">Tier-2</option>
                      <option value="Tier-3">Tier-3</option>
                    </select>
                  </>
                )}

                {activeTab !== 'customers' && (
                  <select
                    aria-label="Filter by status"
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value as 'ALL' | 'active' | 'inactive')
                      setCityPage(1)
                    }}
                    className="h-8 px-2.5 text-xs bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-700"
                  >
                    <option value="ALL">All Status</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                )}

                {hasActiveFilters && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={resetFilters}
                    className="h-8 px-2.5 text-xs border-zinc-200 text-zinc-600 shrink-0"
                  >
                    <RotateCcw className="w-3 h-3 mr-1" />
                    Reset
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Master Table */}
          <Card className="border-zinc-200 shadow-2xs overflow-hidden">
            <div
              tabIndex={0}
              role="region"
              aria-label={`${activeTabMeta.label} records table`}
              className="overflow-x-auto"
            >
              <Table className="min-w-[780px]">
                <caption className="sr-only">{activeTabMeta.label} Master Records</caption>
                <TableHeader className="bg-zinc-50/80 border-b border-zinc-200">
                  <TableRow>
                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px] w-10 text-center">
                      #
                    </TableHead>

                    {activeTab === 'cities' && (
                      <>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">City / District</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">State & Zone</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Postal Region</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">PIN Prefix</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Tier</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Centroid GPS</TableHead>
                      </>
                    )}

                    {activeTab === 'states' && (
                      <>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">State / UT Name</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Code</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Zone</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Postal Circle</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Country</TableHead>
                      </>
                    )}

                    {activeTab === 'zones' && (
                      <>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Zone Code</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Zone Name</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Regional Hub</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px] text-center">States / PINs</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Description</TableHead>
                      </>
                    )}

                    {activeTab === 'countries' && (
                      <>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Country Name</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">ISO Code</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Dial Code</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Currency</TableHead>
                      </>
                    )}

                    {activeTab === 'couriers' && (
                      <>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Courier Partner</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Code</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Contact & Helpline</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Email</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Tracking URL Template</TableHead>
                      </>
                    )}

                    {activeTab === 'customers' && (
                      <>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Customer & Company</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Contact (Email & Phone)</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Tax ID / GSTIN</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px] text-right">Credit Limit ({sym})</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px] text-right">Outstanding ({sym})</TableHead>
                        <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px]">Territory &amp; Address</TableHead>
                      </>
                    )}

                    <TableHead scope="col" className="font-semibold text-zinc-600 text-[11px] text-center">
                      Status
                    </TableHead>
                    <TableHead scope="col" className="text-right font-semibold text-zinc-600 text-[11px]">
                      Action
                    </TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {isLoading ? (
                    <TableRow>
                      <TableCell colSpan={10} className="text-center py-8 text-xs text-zinc-500">
                        Loading {activeTabMeta.label.toLowerCase()} records...
                      </TableCell>
                    </TableRow>
                  ) : displayedItems.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={10} className="text-center py-8 text-xs text-zinc-500">
                        {hasActiveFilters
                          ? `No ${activeTabMeta.label.toLowerCase()} records match the current filters.`
                          : `No ${activeTabMeta.label.toLowerCase()} records found. Click "+ Add ${activeTabMeta.singular}" to register new data.`}
                      </TableCell>
                    </TableRow>
                  ) : (
                    displayedItems.map((item: any, idx: number) => {
                      const rowNum =
                        activeTab === 'cities' ? (safeCityPage - 1) * CITY_PAGE_SIZE + idx + 1 : idx + 1
                      return (
                        <TableRow key={item.id} className="hover:bg-zinc-50/60 border-b border-zinc-100 transition-colors">
                          <TableCell className="text-center font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                            {rowNum}
                          </TableCell>

                          {/* Cities */}
                          {activeTab === 'cities' && (
                            <>
                              <TableCell className="whitespace-nowrap font-medium text-xs text-zinc-900">
                                <div className="flex items-center gap-1.5">
                                  <span>{item.name}</span>
                                  {Boolean(item.is_district) && (
                                    <span className="text-[9px] px-1 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200 font-medium">
                                      District
                                    </span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-xs">
                                <div className="text-zinc-800">{item.state_name || '—'}</div>
                                {item.zone_name && (
                                  <div className="text-[10px] text-zinc-500">{item.zone_name}</div>
                                )}
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-xs text-zinc-600">
                                {item.postal_region || '—'}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-[11px] text-zinc-600">
                                {item.pincode || '—'}
                              </TableCell>
                              <TableCell className="whitespace-nowrap">
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-200">
                                  {item.tier || 'Tier-2'}
                                </span>
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-[11px]">
                                {item.latitude && item.longitude ? (
                                  <a
                                    href={`https://www.google.com/maps?q=${item.latitude},${item.longitude}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-zinc-600 hover:text-zinc-900 hover:underline inline-flex items-center gap-1"
                                  >
                                    <MapPin className="w-3 h-3 text-emerald-600" />
                                    {Number(item.latitude).toFixed(3)}, {Number(item.longitude).toFixed(3)}
                                  </a>
                                ) : (
                                  <span className="text-zinc-400">—</span>
                                )}
                              </TableCell>
                            </>
                          )}

                          {/* States */}
                          {activeTab === 'states' && (
                            <>
                              <TableCell className="whitespace-nowrap font-medium text-xs text-zinc-900">
                                {item.name}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-[11px] text-zinc-700">
                                {item.code || '—'}
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-xs text-zinc-700">
                                {item.zone_name || '—'}
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-xs text-zinc-600">
                                {item.postal_circle || '—'}
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-xs text-zinc-500">
                                {item.country_name || '—'}
                              </TableCell>
                            </>
                          )}

                          {/* Zones */}
                          {activeTab === 'zones' && (
                            <>
                              <TableCell className="whitespace-nowrap font-mono text-[11px] font-semibold text-zinc-900">
                                {item.code}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-medium text-xs text-zinc-800">
                                {item.name}
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-xs text-zinc-700">
                                {item.regional_hub || '—'}
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-center font-mono text-[11px] text-zinc-600">
                                {item.state_count ?? 0} states · {(item.pincode_count ?? 0).toLocaleString('en-IN')} PINs
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-xs text-zinc-500 max-w-xs truncate" title={item.description || undefined}>
                                {item.description || '—'}
                              </TableCell>
                            </>
                          )}

                          {/* Countries */}
                          {activeTab === 'countries' && (
                            <>
                              <TableCell className="whitespace-nowrap font-medium text-xs text-zinc-900">
                                {item.name}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-[11px] text-zinc-700">
                                {item.code}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-[11px] text-zinc-600">
                                {item.phone_code || '—'}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-[11px] text-zinc-600">
                                {item.currency || '—'}
                              </TableCell>
                            </>
                          )}

                          {/* Couriers */}
                          {activeTab === 'couriers' && (
                            <>
                              <TableCell className="whitespace-nowrap font-medium text-xs text-zinc-900">
                                {item.name}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-[11px] font-semibold text-zinc-700">
                                {item.code || '—'}
                              </TableCell>
                              <TableCell className="whitespace-nowrap">
                                <div className="text-xs text-zinc-800">{item.contact_person || '—'}</div>
                                {item.contact_number && (
                                  <div className="font-mono text-[11px] text-zinc-500 mt-0.5">
                                    {item.contact_number}
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-[11px] text-zinc-600">
                                {item.contact_email || '—'}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-[11px] text-zinc-500 max-w-xs truncate">
                                {item.tracking_url_template ? (
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate max-w-[210px]" title={item.tracking_url_template}>
                                      {item.tracking_url_template}
                                    </span>
                                    {formatTrackingUrl(item.tracking_url_template) && (
                                      <a
                                        href={formatTrackingUrl(item.tracking_url_template)!}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        aria-label={`Test tracking link for ${item.name}`}
                                        className="text-zinc-500 hover:text-zinc-900 shrink-0"
                                      >
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    )}
                                  </div>
                                ) : (
                                  '—'
                                )}
                              </TableCell>
                            </>
                          )}

                          {/* Customers */}
                          {activeTab === 'customers' && (
                            <>
                              <TableCell className="whitespace-nowrap">
                                <div className="font-medium text-xs text-zinc-900">{item.name}</div>
                                {item.company && (
                                  <div className="text-[11px] text-zinc-500 flex items-center gap-1 mt-0.5">
                                    <Building className="w-3 h-3 text-zinc-400" />
                                    {item.company}
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="whitespace-nowrap">
                                <div className="text-xs text-zinc-800 font-mono">{item.email}</div>
                                {item.phone && (
                                  <div className="text-[11px] text-zinc-500 font-mono mt-0.5">
                                    {item.phone}
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-[11px] text-zinc-700">
                                {item.tax_number || '—'}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-xs text-right font-medium text-zinc-900">
                                {sym}{Number(item.credit_limit || 0).toLocaleString(loc)}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-xs text-right">
                                {Number(item.outstanding_balance || 0) > 0 ? (
                                  <span className="text-amber-600 font-medium">{sym}{Number(item.outstanding_balance).toLocaleString(loc)}</span>
                                ) : (
                                  <span className="text-emerald-600 font-medium">{sym}0</span>
                                )}
                              </TableCell>
                              <TableCell className="text-xs text-zinc-500 max-w-xs" title={item.address || undefined}>
                                {(item.city_name || item.state_name || item.pincode) && (
                                  <div className="text-[11px] font-medium text-zinc-800 truncate">
                                    {[item.city_name, item.state_name, item.pincode].filter(Boolean).join(' · ')}
                                  </div>
                                )}
                                <div className="truncate">{item.address || '—'}</div>
                              </TableCell>
                            </>
                          )}

                          <TableCell className="text-center whitespace-nowrap">
                            {activeTab === 'customers' ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Active
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleToggleStatus(item)}
                                disabled={updateMutation.isPending}
                                aria-label={`Toggle status for ${item.name} (currently ${item.is_active ? 'Active' : 'Inactive'})`}
                                className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                                  item.is_active
                                    ? 'bg-zinc-900 text-white hover:bg-zinc-700'
                                    : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 border border-zinc-200'
                                }`}
                              >
                                {item.is_active ? 'Active' : 'Inactive'}
                              </button>
                            )}
                          </TableCell>

                          <TableCell className="text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleOpenEdit(item)}
                                aria-label={`Edit ${item.name}`}
                                className="h-7 w-7 p-0 text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100"
                                title={`Edit ${item.name}`}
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
                                title={`Delete ${item.name}`}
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

            {activeTab === 'cities' && currentItems.length > CITY_PAGE_SIZE && (
              <div className="px-4 py-2.5 bg-zinc-50/70 border-t border-zinc-200 flex items-center justify-between text-xs text-zinc-600">
                <div>
                  Showing <span className="font-mono font-semibold text-zinc-900">{(safeCityPage - 1) * CITY_PAGE_SIZE + 1}</span>–
                  <span className="font-mono font-semibold text-zinc-900">
                    {Math.min(safeCityPage * CITY_PAGE_SIZE, currentItems.length)}
                  </span>{' '}
                  of <span className="font-mono font-semibold text-zinc-900">{currentItems.length}</span> cities/districts
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safeCityPage <= 1}
                    onClick={() => setCityPage((p) => Math.max(1, p - 1))}
                    className="h-7 px-2 text-xs border-zinc-200"
                  >
                    <ChevronLeft className="w-3.5 h-3.5 mr-0.5" />
                    Prev
                  </Button>
                  <span className="px-2 font-mono text-[11px]">
                    Page {safeCityPage} / {cityTotalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safeCityPage >= cityTotalPages}
                    onClick={() => setCityPage((p) => Math.min(cityTotalPages, p + 1))}
                    className="h-7 px-2 text-xs border-zinc-200"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Add / Edit Dialog */}
      <Dialog
        open={isFormOpen}
        onOpenChange={setIsFormOpen}
        maxWidth="max-w-md"
        ariaLabel={editingItem ? `Edit ${activeTabMeta.singular}` : `Add New ${activeTabMeta.singular}`}
      >
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold text-zinc-900">
            {editingItem ? `Edit ${activeTabMeta.singular}` : `Add New ${activeTabMeta.singular}`}
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Provide details for this {activeTabMeta.singular.toLowerCase()} record.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmitForm} className="space-y-3 mt-4">
          {/* City Fields */}
          {activeTab === 'cities' && (
            <>
              <div>
                <Label htmlFor="cityNameInput" className="text-[11px] font-medium text-zinc-700">
                  City / District Name *
                </Label>
                <Input
                  id="cityNameInput"
                  required
                  autoFocus
                  placeholder="e.g. Mumbai, Bengaluru"
                  value={cityName}
                  onChange={(e) => setCityName(e.target.value)}
                  className="h-8 text-xs mt-1 bg-zinc-50/50"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="cityCountrySelect" className="text-[11px] font-medium text-zinc-700">
                    Country
                  </Label>
                  <select
                    id="cityCountrySelect"
                    value={cityCountryId}
                    onChange={(e) => {
                      const nextCountry = Number(e.target.value)
                      setCityCountryId(nextCountry)
                      const nextStates = nextCountry
                        ? states.filter((s) => Number(s.country_id) === nextCountry)
                        : states
                      setCityStateId(nextStates[0]?.id || 0)
                    }}
                    className="w-full h-8 px-2 text-xs mt-1 bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-800"
                  >
                    <option value={0}>All Countries</option>
                    {countries.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="cityStateSelect" className="text-[11px] font-medium text-zinc-700">
                    State *
                  </Label>
                  <select
                    id="cityStateSelect"
                    required
                    value={cityStateId}
                    onChange={(e) => setCityStateId(Number(e.target.value))}
                    className="w-full h-8 px-2 text-xs mt-1 bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-800"
                  >
                    <option value="">Select state...</option>
                    {modalStatesForCity.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label htmlFor="cityPincodeInput" className="text-[11px] font-medium text-zinc-700">
                    PIN Prefix
                  </Label>
                  <Input
                    id="cityPincodeInput"
                    placeholder="e.g. 400"
                    value={cityPincode}
                    onChange={(e) => setCityPincode(e.target.value)}
                    className="h-8 text-xs mt-1 font-mono bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="cityTierSelect" className="text-[11px] font-medium text-zinc-700">
                    City Tier
                  </Label>
                  <select
                    id="cityTierSelect"
                    value={cityTier}
                    onChange={(e) => setCityTier(e.target.value)}
                    className="w-full h-8 px-2 text-xs mt-1 bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-800"
                  >
                    <option value="Tier-1">Tier-1</option>
                    <option value="Tier-2">Tier-2</option>
                    <option value="Tier-3">Tier-3</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="cityRegionInput" className="text-[11px] font-medium text-zinc-700">
                    Postal Region
                  </Label>
                  <Input
                    id="cityRegionInput"
                    placeholder="e.g. Pune Region"
                    value={cityRegion}
                    onChange={(e) => setCityRegion(e.target.value)}
                    className="h-8 text-xs mt-1 bg-zinc-50/50"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="cityLatInput" className="text-[11px] font-medium text-zinc-700">
                    Centroid Latitude
                  </Label>
                  <Input
                    id="cityLatInput"
                    placeholder="e.g. 19.0760"
                    value={cityLat}
                    onChange={(e) => setCityLat(e.target.value)}
                    className="h-8 text-xs mt-1 font-mono bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="cityLonInput" className="text-[11px] font-medium text-zinc-700">
                    Centroid Longitude
                  </Label>
                  <Input
                    id="cityLonInput"
                    placeholder="e.g. 72.8777"
                    value={cityLon}
                    onChange={(e) => setCityLon(e.target.value)}
                    className="h-8 text-xs mt-1 font-mono bg-zinc-50/50"
                  />
                </div>
              </div>
            </>
          )}

          {/* State Fields */}
          {activeTab === 'states' && (
            <>
              <div>
                <Label htmlFor="stateNameInput" className="text-[11px] font-medium text-zinc-700">
                  State / UT Name *
                </Label>
                <Input
                  id="stateNameInput"
                  required
                  autoFocus
                  placeholder="e.g. Maharashtra, Karnataka"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  className="h-8 text-xs mt-1 bg-zinc-50/50"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="stateCodeInput" className="text-[11px] font-medium text-zinc-700">
                    State Code
                  </Label>
                  <Input
                    id="stateCodeInput"
                    placeholder="e.g. MH, KA"
                    value={stateCode}
                    onChange={(e) => setStateCode(e.target.value.toUpperCase())}
                    className="h-8 text-xs mt-1 font-mono uppercase bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="stateCountrySelect" className="text-[11px] font-medium text-zinc-700">
                    Country *
                  </Label>
                  <select
                    id="stateCountrySelect"
                    required
                    value={stateCountryId}
                    onChange={(e) => setStateCountryId(Number(e.target.value))}
                    className="w-full h-8 px-2 text-xs mt-1 bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-800"
                  >
                    <option value="">Select country...</option>
                    {countries.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="stateZoneSelect" className="text-[11px] font-medium text-zinc-700">
                    Operational Zone
                  </Label>
                  <select
                    id="stateZoneSelect"
                    value={stateZoneId}
                    onChange={(e) => setStateZoneId(e.target.value)}
                    className="w-full h-8 px-2 text-xs mt-1 bg-zinc-50/50 border border-zinc-200 rounded-md text-zinc-800"
                  >
                    <option value="">Unassigned</option>
                    {zones.map((z) => (
                      <option key={z.id} value={String(z.id)}>
                        {z.name} ({z.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="stateCircleInput" className="text-[11px] font-medium text-zinc-700">
                    Postal Circle
                  </Label>
                  <Input
                    id="stateCircleInput"
                    placeholder="e.g. Maharashtra Circle"
                    value={statePostalCircle}
                    onChange={(e) => setStatePostalCircle(e.target.value)}
                    className="h-8 text-xs mt-1 bg-zinc-50/50"
                  />
                </div>
              </div>
            </>
          )}

          {/* Zone Fields */}
          {activeTab === 'zones' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="zoneCodeInput" className="text-[11px] font-medium text-zinc-700">
                    Zone Code *
                  </Label>
                  <Input
                    id="zoneCodeInput"
                    required
                    autoFocus
                    placeholder="e.g. ZN-NORTH"
                    value={zoneCode}
                    onChange={(e) => setZoneCode(e.target.value.toUpperCase())}
                    className="h-8 text-xs mt-1 font-mono uppercase bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="zoneNameInput" className="text-[11px] font-medium text-zinc-700">
                    Zone Name *
                  </Label>
                  <Input
                    id="zoneNameInput"
                    required
                    placeholder="e.g. North Zone"
                    value={zoneName}
                    onChange={(e) => setZoneName(e.target.value)}
                    className="h-8 text-xs mt-1 bg-zinc-50/50"
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="zoneRegionalHubInput" className="text-[11px] font-medium text-zinc-700">
                  Regional Hub
                </Label>
                <Input
                  id="zoneRegionalHubInput"
                  placeholder="e.g. Delhi Central Hub"
                  value={zoneRegionalHub}
                  onChange={(e) => setZoneRegionalHub(e.target.value)}
                  className="h-8 text-xs mt-1 bg-zinc-50/50"
                />
              </div>
              <div>
                <Label htmlFor="zoneDescInput" className="text-[11px] font-medium text-zinc-700">
                  Description / Territory Coverage
                </Label>
                <Input
                  id="zoneDescInput"
                  placeholder="States & operational hubs covered"
                  value={zoneDesc}
                  onChange={(e) => setZoneDesc(e.target.value)}
                  className="h-8 text-xs mt-1 bg-zinc-50/50"
                />
              </div>
            </>
          )}

          {/* Country Fields */}
          {activeTab === 'countries' && (
            <>
              <div>
                <Label htmlFor="countryNameInput" className="text-[11px] font-medium text-zinc-700">
                  Country Name *
                </Label>
                <Input
                  id="countryNameInput"
                  required
                  autoFocus
                  placeholder="e.g. India, United States"
                  value={countryName}
                  onChange={(e) => setCountryName(e.target.value)}
                  className="h-8 text-xs mt-1 bg-zinc-50/50"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label htmlFor="countryCodeInput" className="text-[11px] font-medium text-zinc-700">
                    ISO Code *
                  </Label>
                  <Input
                    id="countryCodeInput"
                    required
                    placeholder="IN"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                    className="h-8 text-xs mt-1 font-mono uppercase bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="countryPhoneInput" className="text-[11px] font-medium text-zinc-700">
                    Dial Code
                  </Label>
                  <Input
                    id="countryPhoneInput"
                    placeholder="+91"
                    value={countryPhoneCode}
                    onChange={(e) => setCountryPhoneCode(e.target.value)}
                    className="h-8 text-xs mt-1 font-mono bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="countryCurrencyInput" className="text-[11px] font-medium text-zinc-700">
                    Currency
                  </Label>
                  <Input
                    id="countryCurrencyInput"
                    placeholder="INR"
                    value={countryCurrency}
                    onChange={(e) => setCountryCurrency(e.target.value.toUpperCase())}
                    className="h-8 text-xs mt-1 font-mono uppercase bg-zinc-50/50"
                  />
                </div>
              </div>
            </>
          )}

          {/* Courier Fields */}
          {activeTab === 'couriers' && (
            <>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <Label htmlFor="courierNameInput" className="text-[11px] font-medium text-zinc-700">
                    Courier Partner Name *
                  </Label>
                  <Input
                    id="courierNameInput"
                    required
                    autoFocus
                    placeholder="e.g. Blue Dart Express"
                    value={courierName}
                    onChange={(e) => {
                      const val = e.target.value
                      setCourierName(val)
                      if (!editingItem && !courierCodeTouched) {
                        setCourierCode(suggestCourierCode(val))
                      }
                    }}
                    className="h-8 text-xs mt-1 bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="courierCodeInput" className="text-[11px] font-medium text-zinc-700">
                    Code *
                  </Label>
                  <Input
                    id="courierCodeInput"
                    required
                    placeholder="BLUEDART"
                    value={courierCode}
                    onChange={(e) => {
                      setCourierCodeTouched(true)
                      setCourierCode(e.target.value.toUpperCase())
                    }}
                    className="h-8 text-xs mt-1 font-mono uppercase bg-zinc-50/50"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="courierPersonInput" className="text-[11px] font-medium text-zinc-700">
                    Contact Person / Desk
                  </Label>
                  <Input
                    id="courierPersonInput"
                    placeholder="e.g. Enterprise Desk"
                    value={courierContactPerson}
                    onChange={(e) => setCourierContactPerson(e.target.value)}
                    className="h-8 text-xs mt-1 bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="courierPhoneInput" className="text-[11px] font-medium text-zinc-700">
                    Helpline / Phone
                  </Label>
                  <Input
                    id="courierPhoneInput"
                    placeholder="e.g. +91 22 2839 6444"
                    value={courierContact}
                    maxLength={16}
                    aria-invalid={courierContact.trim() !== '' && !!getHelplinePhoneError(courierContact, false)}
                    aria-describedby={courierContact.trim() && getHelplinePhoneError(courierContact, false) ? 'courierPhoneError' : undefined}
                    onChange={(e) => setCourierContact(sanitizePhoneInput(e.target.value))}
                    className={`h-8 text-xs mt-1 font-mono bg-zinc-50/50 ${
                      courierContact.trim() && getHelplinePhoneError(courierContact, false) ? 'border-red-500 focus:ring-red-400' : ''
                    }`}
                  />
                  {courierContact.trim() && getHelplinePhoneError(courierContact, false) && (
                    <p id="courierPhoneError" className="text-[10px] text-red-600 mt-1 font-medium">
                      {getHelplinePhoneError(courierContact, false)}
                    </p>
                  )}
                </div>
              </div>
              <div>
                <Label htmlFor="courierEmailInput" className="text-[11px] font-medium text-zinc-700">
                  Contact Email
                </Label>
                <Input
                  id="courierEmailInput"
                  type="email"
                  placeholder="e.g. support@bluedart.com"
                  value={courierEmail}
                  aria-invalid={courierEmail.trim() !== '' && !isValidEmail(courierEmail)}
                  aria-describedby={courierEmail.trim() && getEmailError(courierEmail, false) ? 'courierEmailError' : undefined}
                  onChange={(e) => setCourierEmail(e.target.value)}
                  className={`h-8 text-xs mt-1 font-mono bg-zinc-50/50 ${
                    courierEmail.trim() && getEmailError(courierEmail, false) ? 'border-red-500 focus:ring-red-400' : ''
                  }`}
                />
                {courierEmail.trim() && getEmailError(courierEmail, false) && (
                  <p id="courierEmailError" className="text-[10px] text-red-600 mt-1 font-medium">
                    {getEmailError(courierEmail, false)}
                  </p>
                )}
              </div>
              <div>
                <Label htmlFor="courierTrackingInput" className="text-[11px] font-medium text-zinc-700">
                  Tracking URL Template
                </Label>
                <p id="courierTrackingHint" className="text-[10px] text-zinc-500 mt-0.5">
                  Optional URL using {'{AWB}'} or {'{tracking_number}'} placeholder.
                </p>
                <Input
                  id="courierTrackingInput"
                  aria-describedby="courierTrackingHint"
                  placeholder="https://track.courier.com/?awb={AWB}"
                  value={courierTracking}
                  onChange={(e) => setCourierTracking(e.target.value)}
                  className="h-8 text-xs mt-1 font-mono text-[11px] bg-zinc-50/50"
                />
              </div>
            </>
          )}

          {/* Customer Fields */}
          {activeTab === 'customers' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="customerNameInput" className="text-[11px] font-medium text-zinc-700">
                    Customer Name *
                  </Label>
                  <Input
                    id="customerNameInput"
                    required
                    autoFocus
                    placeholder="e.g. Rajesh Kumar"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="h-8 text-xs mt-1 bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="customerCompanyInput" className="text-[11px] font-medium text-zinc-700">
                    Company / Organization
                  </Label>
                  <Input
                    id="customerCompanyInput"
                    placeholder="e.g. Tata Power Ltd."
                    value={customerCompany}
                    onChange={(e) => setCustomerCompany(e.target.value)}
                    className="h-8 text-xs mt-1 bg-zinc-50/50"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="customerEmailInput" className="text-[11px] font-medium text-zinc-700">
                    Email Address *
                  </Label>
                  <Input
                    id="customerEmailInput"
                    required
                    type="email"
                    placeholder="e.g. rajesh@tatapower.com"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    className="h-8 text-xs mt-1 bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="customerPhoneInput" className="text-[11px] font-medium text-zinc-700">
                    Phone / Mobile
                  </Label>
                  <Input
                    id="customerPhoneInput"
                    placeholder="e.g. 9876543210"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(sanitizePhoneInput(e.target.value))}
                    className="h-8 text-xs mt-1 font-mono bg-zinc-50/50"
                  />
                  {customerPhone.trim() && getPhoneError(customerPhone, false) && (
                    <p className="text-[10px] text-red-600 mt-1 font-medium">{getPhoneError(customerPhone, false)}</p>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="customerTaxInput" className="text-[11px] font-medium text-zinc-700">
                    Tax ID / GSTIN
                  </Label>
                  <Input
                    id="customerTaxInput"
                    placeholder="e.g. 27AABCU9603R1ZM"
                    value={customerTaxNumber}
                    onChange={(e) => setCustomerTaxNumber(e.target.value.toUpperCase())}
                    className="h-8 text-xs mt-1 font-mono uppercase bg-zinc-50/50"
                  />
                </div>
                <div>
                  <Label htmlFor="customerCreditInput" className="text-[11px] font-medium text-zinc-700">
                    Credit Limit ({sym})
                  </Label>
                  <Input
                    id="customerCreditInput"
                    type="number"
                    min="0"
                    step="1000"
                    placeholder="500000"
                    value={customerCreditLimit}
                    onChange={(e) => setCustomerCreditLimit(e.target.value)}
                    className="h-8 text-xs mt-1 font-mono bg-zinc-50/50"
                  />
                </div>
              </div>
              <div className="p-2 rounded-md bg-zinc-50 border border-zinc-200/80 space-y-2">
                <div className="flex items-center gap-1.5">
                  <Input
                    type="text"
                    inputMode="numeric"
                    aria-label="Customer 6-digit PIN code"
                    placeholder="PIN Code (e.g. 400093) — auto-fills Zone/State/City"
                    value={custPinQuery}
                    onChange={(e) => setCustPinQuery(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                    className="h-7 text-xs font-mono bg-white"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isLookingUpPin}
                    onClick={handleLookupCustomerPin}
                    className="h-7 px-2.5 text-[11px] shrink-0 border-zinc-300"
                  >
                    <Sparkles className="w-3 h-3 mr-1" />
                    {isLookingUpPin ? 'Looking...' : 'Fill PIN'}
                  </Button>
                </div>
                {custPinNote && <p className="text-[10px] text-zinc-600">{custPinNote}</p>}
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <Label htmlFor="custZoneSelect" className="text-[10px] font-medium text-zinc-600">
                      Zone
                    </Label>
                    <select
                      id="custZoneSelect"
                      value={customerZoneId}
                      onChange={(e) => {
                        setCustomerZoneId(e.target.value)
                        setCustomerStateId('')
                        setCustomerCityId('')
                      }}
                      className="w-full h-7 text-[11px] px-1.5 rounded border border-zinc-200 bg-white mt-0.5"
                    >
                      <option value="">All / Auto</option>
                      {zones.map((z) => (
                        <option key={z.id} value={z.id}>
                          {z.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="custStateSelect" className="text-[10px] font-medium text-zinc-600">
                      State
                    </Label>
                    <select
                      id="custStateSelect"
                      value={customerStateId}
                      onChange={(e) => {
                        const sid = e.target.value
                        setCustomerStateId(sid)
                        setCustomerCityId('')
                        const st = states.find((s) => String(s.id) === sid)
                        if (st?.zone_id) setCustomerZoneId(String(st.zone_id))
                      }}
                      className="w-full h-7 text-[11px] px-1.5 rounded border border-zinc-200 bg-white mt-0.5"
                    >
                      <option value="">Select State</option>
                      {states
                        .filter((s) => !customerZoneId || String(s.zone_id || '') === customerZoneId)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="custCitySelect" className="text-[10px] font-medium text-zinc-600">
                      City / District
                    </Label>
                    <select
                      id="custCitySelect"
                      value={customerCityId}
                      onChange={(e) => {
                        const cid = e.target.value
                        setCustomerCityId(cid)
                        const ct = cities.find((c) => String(c.id) === cid)
                        if (ct?.state_id) setCustomerStateId(String(ct.state_id))
                        if (ct?.zone_id) setCustomerZoneId(String(ct.zone_id))
                      }}
                      className="w-full h-7 text-[11px] px-1.5 rounded border border-zinc-200 bg-white mt-0.5"
                    >
                      <option value="">Select City</option>
                      {cities
                        .filter((c) => {
                          if (customerStateId) return String(c.state_id) === customerStateId
                          if (customerZoneId) return String(c.zone_id || '') === customerZoneId
                          return true
                        })
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
              </div>
              <div>
                <Label htmlFor="customerAddressInput" className="text-[11px] font-medium text-zinc-700">
                  Billing / Shipping Address
                </Label>
                <textarea
                  id="customerAddressInput"
                  rows={2}
                  placeholder="e.g. Plot No. 42, MIDC Industrial Area, Andheri East, Mumbai 400093"
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  className="w-full text-xs p-2 rounded-md border border-zinc-200 bg-zinc-50/50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-zinc-950 mt-1 resize-none"
                />
              </div>
            </>
          )}

          {/* Active Toggle */}
          {activeTab !== 'customers' && (
            <div className="flex items-center gap-2 pt-2 border-t border-zinc-100">
              <input
                type="checkbox"
                id="isActiveMasterToggle"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-500"
              />
              <label htmlFor="isActiveMasterToggle" className="text-xs text-zinc-700 select-none">
                Active in operations
              </label>
            </div>
          )}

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
              disabled={
                createMutation.isPending ||
                updateMutation.isPending ||
                isCourierValidationInvalid ||
                isCustomerValidationInvalid
              }
              className="h-7.5 text-xs bg-zinc-900 hover:bg-black text-white"
            >
              {createMutation.isPending || updateMutation.isPending
                ? 'Saving...'
                : editingItem
                ? 'Save Changes'
                : `Create ${activeTabMeta.singular}`}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog
        open={isDeleteOpen}
        onOpenChange={setIsDeleteOpen}
        maxWidth="max-w-sm"
        ariaLabel={`Delete ${activeTabMeta.singular}`}
      >
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold text-zinc-900">
            Delete {activeTabMeta.singular}
          </DialogTitle>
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
