import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  FilePlus2,
  History,
  Info,
  Loader2,
  MapPin,
  Search,
  Ticket,
  Wrench,
} from 'lucide-react'
import { customerApi, serviceTicketApi, siteAssetApi } from '@/api/services'
import type { Customer, CustomerSite, ServiceTicket, ServiceTicketPriority } from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/searchable-select'

const SITE_STATUS_OPTIONS = ['Operational', 'Non Operational', 'Chronic'] as const
const CALL_TYPE_OPTIONS = [
  { value: 'service', label: 'Service Call' },
  { value: 'pm', label: 'PM Call' },
  { value: 'dere', label: 'De-Re Installation' },
] as const
const PRIORITY_OPTIONS: { value: ServiceTicketPriority; label: string }[] = [
  { value: 'LOW', label: 'Low' },
  { value: 'NORMAL', label: 'Normal' },
  { value: 'HIGH', label: 'High' },
  { value: 'URGENT', label: 'Urgent' },
]
const PROBLEM_PRESETS = [
  'UPS Down',
  'Battery Backup issue',
  'UPS Beap Sound',
  'Servo Issue',
  'IT Not Working',
  'UPS Output abnormal',
  'Solar Issue',
  'Chronic Issue',
  'Others',
] as const

const OPEN_TICKET_STATUSES = new Set(['NEW', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD', 'REOPENED'])

interface FormState {
  subject: string
  siteStatus: string
  customerId: string
  customerCompany: string
  poNumber: string
  siteCode: string
  bankName: string
  stateName: string
  branchName: string
  cityName: string
  address: string
  pincode: string
  areaName: string
  callType: string
  priority: ServiceTicketPriority
  categoryId: string
  problemPreset: string
  problemDescription: string
  contactName: string
  contactPhone: string
  contactEmail: string
  sendWhatsapp: boolean
  whatsappNumbers: string
  sendEmail: boolean
  ccEmails: string
  approvedBy: string
  approvalRef: string
  sourceReference: string
}

const INITIAL_FORM: FormState = {
  subject: '',
  siteStatus: 'Operational',
  customerId: '',
  customerCompany: '',
  poNumber: '',
  siteCode: '',
  bankName: '',
  stateName: '',
  branchName: '',
  cityName: '',
  address: '',
  pincode: '',
  areaName: '',
  callType: 'service',
  priority: 'NORMAL',
  categoryId: '',
  problemPreset: '',
  problemDescription: '',
  contactName: '',
  contactPhone: '',
  contactEmail: '',
  sendWhatsapp: true,
  whatsappNumbers: '',
  sendEmail: true,
  ccEmails: '',
  approvedBy: '',
  approvalRef: '',
  sourceReference: '',
}

type FieldKey =
  | 'subject'
  | 'siteStatus'
  | 'siteCode'
  | 'bankName'
  | 'branchName'
  | 'address'
  | 'callType'
  | 'problemPreset'
  | 'problemDescription'
  | 'contactName'
  | 'contactPhone'
  | 'contactEmail'

const FIELD_ORDER: FieldKey[] = [
  'subject',
  'siteStatus',
  'siteCode',
  'bankName',
  'branchName',
  'address',
  'callType',
  'problemPreset',
  'problemDescription',
  'contactName',
  'contactPhone',
  'contactEmail',
]

function validateField(key: FieldKey, value: string): string {
  const v = value.trim()
  switch (key) {
    case 'subject':
      return v ? '' : 'Enter a short ticket subject.'
    case 'siteStatus':
      return v ? '' : 'Select a site status.'
    case 'siteCode':
      return v ? '' : 'Enter the Site / ATM ID.'
    case 'bankName':
      return v ? '' : 'Enter the Bank / End User name.'
    case 'branchName':
      return v ? '' : 'Select or enter the servicing branch.'
    case 'address':
      return v ? '' : 'Enter the site address.'
    case 'callType':
      return v ? '' : 'Select the call log type.'
    case 'problemPreset':
      return v ? '' : 'Select a problem category.'
    case 'problemDescription':
      return v ? '' : 'Enter problem details.'
    case 'contactName':
      return v ? '' : 'Enter the contact person name.'
    case 'contactPhone': {
      if (!v) return 'Enter a contact phone number.'
      const digits = v.replace(/\D/g, '')
      return digits.length >= 10 && digits.length <= 15
        ? ''
        : 'Enter a valid 10–15 digit phone number.'
    }
    case 'contactEmail': {
      if (!v) return 'Enter a contact email address.'
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
        ? ''
        : 'Enter a valid email address.'
    }
    default:
      return ''
  }
}

function formatTicketDescription(form: FormState): string {
  const callLabel =
    CALL_TYPE_OPTIONS.find((c) => c.value === form.callType)?.label || form.callType
  const lines = [
    form.problemDescription.trim(),
    '',
    '--- Service Request Details ---',
    `Call Log Type: ${callLabel}`,
    `Site Status: ${form.siteStatus}`,
    `Problem Type: ${form.problemPreset}`,
  ]
  if (form.customerCompany.trim()) lines.push(`Customer: ${form.customerCompany.trim()}`)
  if (form.poNumber.trim()) lines.push(`PO No: ${form.poNumber.trim()}`)
  if (form.siteCode.trim()) lines.push(`Site / ATM ID: ${form.siteCode.trim()}`)
  if (form.bankName.trim()) lines.push(`Bank Name: ${form.bankName.trim()}`)
  if (form.branchName.trim()) lines.push(`Branch: ${form.branchName.trim()}`)
  if (form.stateName.trim()) lines.push(`State: ${form.stateName.trim()}`)
  if (form.cityName.trim()) lines.push(`City: ${form.cityName.trim()}`)
  if (form.areaName.trim()) lines.push(`Area: ${form.areaName.trim()}`)
  if (form.pincode.trim()) lines.push(`Pin Code: ${form.pincode.trim()}`)
  if (form.address.trim()) lines.push(`Address: ${form.address.trim()}`)
  if (form.sendWhatsapp && form.whatsappNumbers.trim()) {
    lines.push(`WhatsApp Numbers: ${form.whatsappNumbers.trim()}`)
  }
  if (form.sendEmail && form.ccEmails.trim()) {
    lines.push(`CC Emails: ${form.ccEmails.trim()}`)
  }
  if (form.approvedBy.trim()) lines.push(`Approved By: ${form.approvedBy.trim()}`)
  if (form.approvalRef.trim()) lines.push(`Approval Reference: ${form.approvalRef.trim()}`)
  return lines.join('\n')
}

function generateSourceReference(): string {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase()
  return `WEB-SR-${stamp}-${rand}`
}

export function ServiceRequestNewPage() {
  const queryClient = useQueryClient()
  const formRef = useRef<HTMLFormElement | null>(null)

  const [form, setForm] = useState<FormState>(INITIAL_FORM)
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({})
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({})
  const [liveMessage, setLiveMessage] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [createdTicket, setCreatedTicket] = useState<ServiceTicket | null>(null)

  // Right-rail site lookup state (legacy service1.php right column)
  const [searchBy, setSearchBy] = useState<'atmid' | 'add'>('atmid')
  const [lookupQuery, setLookupQuery] = useState('')
  const [activeLookup, setActiveLookup] = useState<{ by: 'atmid' | 'add'; q: string } | null>(null)
  const [atmLookupMessage, setAtmLookupMessage] = useState<string | null>(null)
  const [historySiteCode, setHistorySiteCode] = useState('')
  const [siteLookupLoading, setSiteLookupLoading] = useState(false)
  const [referenceNowMs] = useState(() => Date.now())

  // Load site metadata (gracefully handles Repair role where /api/sites may be restricted)
  const metadataQuery = useQuery({
    queryKey: ['sites', 'form-metadata'],
    queryFn: () => siteAssetApi.getFormMetadata(),
    retry: false,
  })

  // Fallback customers list if /api/sites/form-metadata is unavailable or forbidden
  const customersFallbackQuery = useQuery({
    queryKey: ['customers', 'all-for-sr'],
    queryFn: async () => {
      const res = await customerApi.getAll({ all: true })
      return Array.isArray(res) ? res : res.data || []
    },
    enabled: metadataQuery.isError,
    retry: false,
  })

  const categoriesQuery = useQuery({
    queryKey: ['service-categories', 'active'],
    queryFn: () => serviceTicketApi.listCategories(true),
    retry: false,
  })

  const customerSitesQuery = useQuery({
    queryKey: ['sites', 'sr-customer-list', form.customerId],
    queryFn: () => siteAssetApi.listSites({ page: 1, limit: 100 }),
    enabled: metadataQuery.isSuccess,
    retry: false,
  })

  const searchSitesQuery = useQuery({
    queryKey: ['sites', 'sr-lookup', activeLookup?.by, activeLookup?.q],
    queryFn: () => siteAssetApi.listSites({ page: 1, limit: 15, search: activeLookup!.q }),
    enabled: !!activeLookup?.q,
    retry: false,
  })

  const historyQuery = useQuery({
    queryKey: ['service-tickets', 'site-history', historySiteCode],
    queryFn: () => serviceTicketApi.list({ search: historySiteCode, page: 1, limit: 10 }),
    enabled: !!historySiteCode.trim(),
    retry: false,
  })

  const customers = useMemo(() => {
    if (metadataQuery.data?.customers?.length) {
      return metadataQuery.data.customers
    }
    return (customersFallbackQuery.data || []).map((c: Customer) => ({
      id: c.id,
      name: c.name,
      company: c.company,
      email: c.email,
      phone: c.phone,
      address: c.address,
    }))
  }, [metadataQuery.data?.customers, customersFallbackQuery.data])

  const branches = metadataQuery.data?.branches || []
  const activeCategories = categoriesQuery.data || []

  const matchingCustomerSites = useMemo(() => {
    const allSites = customerSitesQuery.data?.data || []
    if (!form.customerId) return allSites.slice(0, 50)
    return allSites.filter((s) => String(s.customer_id) === form.customerId)
  }, [customerSitesQuery.data?.data, form.customerId])

  const poSuggestions = useMemo(() => {
    const set = new Set<string>()
    matchingCustomerSites.forEach((s) => {
      if (s.po_number) set.add(s.po_number)
    })
    return Array.from(set)
  }, [matchingCustomerSites])

  const siteHistoryItems = useMemo(
    () => historyQuery.data?.items || [],
    [historyQuery.data?.items]
  )
  const historyAlerts = useMemo(() => {
    const openCount = siteHistoryItems.filter((t) => OPEN_TICKET_STATUSES.has(t.status)).length
    const oneYearAgo = referenceNowMs - 365 * 24 * 60 * 60 * 1000
    const fifteenDaysAgo = referenceNowMs - 15 * 24 * 60 * 60 * 1000
    const yearCount = siteHistoryItems.filter(
      (t) => new Date(t.created_at).getTime() >= oneYearAgo
    ).length
    const closedWithin15 = siteHistoryItems.filter(
      (t) =>
        t.closed_at && new Date(t.closed_at).getTime() >= fifteenDaysAgo
    ).length
    return { openCount, yearCount, closedWithin15 }
  }, [siteHistoryItems, referenceNowMs])

  const updateField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    if (key in errors && errors[key as FieldKey]) {
      const nextErr = validateField(key as FieldKey, String(value))
      setErrors((prev) => ({ ...prev, [key]: nextErr }))
    }
  }

  const handleBlur = (key: FieldKey) => {
    setTouched((prev) => ({ ...prev, [key]: true }))
    const msg = validateField(key, String(form[key] ?? ''))
    setErrors((prev) => ({ ...prev, [key]: msg }))
    if (msg) {
      setLiveMessage(msg)
    }
  }

  const applySiteRecord = (site: Partial<CustomerSite> & Record<string, any>) => {
    const customerId = site.customer_id ? String(site.customer_id) : form.customerId
    const matchedCust = customers.find((c) => String(c.id) === customerId)
    const siteCodeVal = String(site.site_code || site.atm_id || form.siteCode || '')

    setForm((prev) => ({
      ...prev,
      customerId,
      customerCompany:
        matchedCust?.company || matchedCust?.name || site.customer_name || prev.customerCompany,
      poNumber: site.po_number || prev.poNumber,
      siteCode: siteCodeVal,
      bankName: site.bank_end_user || site.bank_name || site.site_name || prev.bankName,
      branchName: site.branch_name || prev.branchName,
      stateName: site.state_name || prev.stateName,
      cityName: site.city_name || prev.cityName,
      areaName: site.area_landmark || site.area || prev.areaName,
      pincode: site.pincode || prev.pincode,
      address: site.address || prev.address,
      contactName: site.spoc_name || prev.contactName,
      contactPhone: site.spoc_phone || prev.contactPhone,
      contactEmail: site.spoc_email || prev.contactEmail,
    }))
    if (siteCodeVal) {
      setHistorySiteCode(siteCodeVal)
    }
    setErrors((prev) => ({
      ...prev,
      siteCode: '',
      bankName: '',
      branchName: site.branch_name ? '' : prev.branchName,
      address: site.address ? '' : prev.address,
    }))
    setLiveMessage(`Loaded site details for ${siteCodeVal || 'selected site'}.`)
  }

  const handleCustomerChange = (customerId: string) => {
    const cust = customers.find((c) => String(c.id) === customerId)
    setForm((prev) => ({
      ...prev,
      customerId,
      customerCompany: cust?.company || cust?.name || '',
      contactName: prev.contactName || cust?.name || '',
      contactPhone: prev.contactPhone || cust?.phone || '',
      contactEmail: prev.contactEmail || cust?.email || '',
    }))
  }

  const handleProblemPresetChange = (preset: string) => {
    setForm((prev) => {
      const nextDesc =
        preset === ''
          ? prev.problemDescription
          : preset === 'Others' || preset === 'Chronic Issue'
            ? prev.problemDescription.trim() === '' ||
              PROBLEM_PRESETS.includes(prev.problemDescription.trim() as any)
              ? `${preset}: `
              : prev.problemDescription
            : preset
      return {
        ...prev,
        problemPreset: preset,
        problemDescription: nextDesc,
        subject: prev.subject.trim()
          ? prev.subject
          : preset
            ? `${preset}${prev.siteCode ? ` — ${prev.siteCode}` : ''}`
            : prev.subject,
      }
    })
    setErrors((prev) => ({ ...prev, problemPreset: '', problemDescription: '' }))
  }

  const handleLookupAtmClick = async () => {
    const code = form.siteCode.trim()
    if (!code) {
      setAtmLookupMessage('Enter a Site / ATM ID before looking up.')
      return
    }
    setSiteLookupLoading(true)
    setAtmLookupMessage(null)
    setHistorySiteCode(code)
    try {
      const res = await siteAssetApi.lookupAtm(code)
      if (res.found && res.site) {
        applySiteRecord(res.site)
        setAtmLookupMessage(`Matched site from ${res.source || 'directory'}.`)
      } else {
        setAtmLookupMessage('No existing site found for that ID. You can enter details manually.')
      }
    } catch (err: any) {
      setAtmLookupMessage(err?.message || 'Site lookup unavailable for your role.')
    } finally {
      setSiteLookupLoading(false)
    }
  }

  const handleRightSearch = (e: React.FormEvent) => {
    e.preventDefault()
    const q = lookupQuery.trim()
    if (!q) {
      setLiveMessage('Enter a search term for Site / ATM ID or address.')
      return
    }
    setActiveLookup({ by: searchBy, q })
    if (searchBy === 'atmid') {
      setHistorySiteCode(q)
    }
  }

  const createMutation = useMutation({
    mutationFn: async (currentForm: FormState) => {
      const payload = {
        source_channel: 'WEB' as const,
        source_reference: currentForm.sourceReference.trim() || generateSourceReference(),
        external_customer_ref: currentForm.siteCode.trim() || undefined,
        category_id: currentForm.categoryId ? Number(currentForm.categoryId) : undefined,
        customer_name: currentForm.contactName.trim(),
        customer_phone: currentForm.contactPhone.trim(),
        customer_email: currentForm.contactEmail.trim(),
        customer_company:
          currentForm.customerCompany.trim() || currentForm.bankName.trim() || undefined,
        subject: currentForm.subject.trim(),
        priority: currentForm.priority,
        description: formatTicketDescription(currentForm),
      }
      const { ticket } = await serviceTicketApi.create(payload)

      // If operator explicitly selected a customer record, ensure the ticket is linked
      const selectedCustId = Number(currentForm.customerId || 0)
      if (selectedCustId > 0 && ticket.customer_id !== selectedCustId) {
        try {
          return await serviceTicketApi.linkCustomer(
            ticket.id,
            selectedCustId,
            'Linked from Service Request New form'
          )
        } catch {
          return ticket
        }
      }
      return ticket
    },
    onSuccess: (ticket) => {
      setCreatedTicket(ticket)
      setSubmitError('')
      setLiveMessage(`Service request ${ticket.ticket_number} created successfully.`)
      queryClient.invalidateQueries({ queryKey: ['service-tickets'] })
      window.scrollTo({ top: 0, behavior: 'smooth' })
    },
    onError: (err: any) => {
      const msg = err?.message || 'Unable to create service request.'
      setSubmitError(err?.status === 403 ? `403 Forbidden: ${msg}` : msg)
      setLiveMessage(msg)
    },
  })

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setSubmitError('')

    const nextErrors: Partial<Record<FieldKey, string>> = {}
    const nextTouched: Partial<Record<FieldKey, boolean>> = {}
    let firstInvalid: FieldKey | null = null

    for (const key of FIELD_ORDER) {
      nextTouched[key] = true
      const msg = validateField(key, String(form[key] ?? ''))
      if (msg) {
        nextErrors[key] = msg
        if (!firstInvalid) firstInvalid = key
      }
    }

    setTouched(nextTouched)
    setErrors(nextErrors)

    if (firstInvalid) {
      const msg = `Please fix ${Object.keys(nextErrors).length} required field(s) before submitting.`
      setLiveMessage(msg)
      const targetId = `sr-${firstInvalid}`
      const el =
        formRef.current?.querySelector<HTMLElement>(`#${targetId}`) ||
        formRef.current?.querySelector<HTMLElement>(`[data-field="${firstInvalid}"]`)
      el?.focus()
      return
    }

    createMutation.mutate(form)
  }

  const handleReset = () => {
    setForm(INITIAL_FORM)
    setErrors({})
    setTouched({})
    setCreatedTicket(null)
    setSubmitError('')
    setAtmLookupMessage(null)
    setHistorySiteCode('')
    setLiveMessage('Form cleared for a new service request.')
  }

  const errId = (key: FieldKey) => (touched[key] && errors[key] ? `sr-${key}-err` : undefined)

  return (
    <div className="space-y-4 pb-10">
      <div aria-live="polite" className="sr-only">
        {liveMessage}
      </div>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Wrench className="w-5 h-5 text-zinc-900" />
            <h1 id="sr-new-form-title" className="text-lg font-bold tracking-tight text-zinc-900">
              New Service Request
            </h1>
          </div>
          <p className="text-xs text-zinc-500 mt-0.5">
            Log a new service, PM, or de-re installation call — modernized from legacy{' '}
            <code className="text-[11px] bg-zinc-100 px-1 py-0.5 rounded">service1.php</code> and
            saved to <code className="text-[11px] bg-zinc-100 px-1 py-0.5 rounded">/api/service-tickets</code>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/service-requests/tickets">
            <Button type="button" variant="outline" size="sm">
              <Ticket className="w-3.5 h-3.5 mr-1.5" />
              View Tickets
            </Button>
          </Link>
        </div>
      </div>

      {/* Confirmation Banner */}
      {createdTicket && (
        <Card className="border-emerald-300 bg-emerald-50/70">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-emerald-950">
                  Service ticket created: <span className="font-mono">{createdTicket.ticket_number}</span>
                </p>
                <p className="text-xs text-emerald-800 mt-0.5">
                  Channel: <strong>{createdTicket.source_channel}</strong> &middot; Status:{' '}
                  <strong>{createdTicket.status}</strong> &middot; Customer Match:{' '}
                  <strong>{createdTicket.customer_status}</strong>
                  {createdTicket.linked_customer_company || createdTicket.customer_company
                    ? ` (${createdTicket.linked_customer_company || createdTicket.customer_company})`
                    : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link to={`/service-requests/tickets?search=${encodeURIComponent(createdTicket.ticket_number)}`}>
                <Button type="button" size="sm">
                  Open Ticket
                  <ArrowRight className="w-3.5 h-3.5 ml-1" />
                </Button>
              </Link>
              <Button type="button" variant="outline" size="sm" onClick={handleReset}>
                <FilePlus2 className="w-3.5 h-3.5 mr-1" />
                Log Another
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {submitError && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <span>{submitError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Main Service Request Form */}
        <form
          ref={formRef}
          aria-labelledby="sr-new-form-title"
          method="post"
          noValidate
          onSubmit={handleSubmit}
          className="lg:col-span-8 space-y-4"
        >
          {/* Section 1: Call Context */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle>Call Context &amp; Classification</CardTitle>
              <CardDescription>Subject, site operational status, call type, and priority.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <fieldset className="space-y-3.5">
                <legend className="sr-only">Call Context and Classification</legend>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <Label htmlFor="sr-subject">
                      Subject <span aria-hidden="true" className="text-rose-600">*</span>
                    </Label>
                    <Input
                      id="sr-subject"
                      name="subject"
                      value={form.subject}
                      onChange={(e) => updateField('subject', e.target.value)}
                      onBlur={() => handleBlur('subject')}
                      required
                      aria-invalid={touched.subject && errors.subject ? 'true' : 'false'}
                      aria-describedby={errId('subject')}
                      placeholder="e.g., UPS Down at ATM Site"
                      error={touched.subject ? errors.subject : undefined}
                    />
                    {touched.subject && errors.subject && (
                      <span id="sr-subject-err" className="sr-only">
                        {errors.subject}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="sr-sourceReference">Client Docket / Source Reference</Label>
                    <Input
                      id="sr-sourceReference"
                      name="source_reference"
                      value={form.sourceReference}
                      onChange={(e) => updateField('sourceReference', e.target.value)}
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="Auto-generated if left blank"
                    />
                  </div>
                </div>

                {/* Site Status (Radio Group — 3 choices) */}
                <fieldset className="space-y-1.5" data-field="siteStatus" tabIndex={-1}>
                  <legend className="text-[11px] font-medium text-zinc-700">
                    Site Status <span aria-hidden="true" className="text-rose-600">*</span>
                  </legend>
                  <div className="flex flex-wrap gap-3">
                    {SITE_STATUS_OPTIONS.map((status) => (
                      <label
                        key={status}
                        className="inline-flex items-center gap-1.5 text-xs text-zinc-800 cursor-pointer border border-zinc-200 rounded-md px-2.5 py-1.5 hover:bg-zinc-50 has-[:checked]:border-zinc-900 has-[:checked]:bg-zinc-900/5"
                      >
                        <input
                          type="radio"
                          name="site_status"
                          value={status}
                          checked={form.siteStatus === status}
                          onChange={() => {
                            updateField('siteStatus', status)
                            if (status === 'Non Operational' && form.priority === 'NORMAL') {
                              updateField('priority', 'HIGH')
                            }
                          }}
                          className="accent-zinc-900"
                        />
                        <span>{status}</span>
                      </label>
                    ))}
                  </div>
                  {touched.siteStatus && errors.siteStatus && (
                    <p id="sr-siteStatus-err" className="text-[11px] text-rose-600">
                      {errors.siteStatus}
                    </p>
                  )}
                </fieldset>

                {/* Call Log Type (Radio Group — 3 choices) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <fieldset className="space-y-1.5" data-field="callType" tabIndex={-1}>
                    <legend className="text-[11px] font-medium text-zinc-700">
                      Call Log Type <span aria-hidden="true" className="text-rose-600">*</span>
                    </legend>
                    <div className="flex flex-wrap gap-2">
                      {CALL_TYPE_OPTIONS.map((opt) => (
                        <label
                          key={opt.value}
                          className="inline-flex items-center gap-1.5 text-xs text-zinc-800 cursor-pointer border border-zinc-200 rounded-md px-2.5 py-1.5 hover:bg-zinc-50 has-[:checked]:border-zinc-900 has-[:checked]:bg-zinc-900/5"
                        >
                          <input
                            type="radio"
                            name="call_type"
                            value={opt.value}
                            checked={form.callType === opt.value}
                            onChange={() => updateField('callType', opt.value)}
                            className="accent-zinc-900"
                          />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  <fieldset className="space-y-1.5">
                    <legend className="text-[11px] font-medium text-zinc-700">Priority</legend>
                    <div className="flex flex-wrap gap-2">
                      {PRIORITY_OPTIONS.map((opt) => (
                        <label
                          key={opt.value}
                          className="inline-flex items-center gap-1.5 text-xs text-zinc-800 cursor-pointer border border-zinc-200 rounded-md px-2.5 py-1.5 hover:bg-zinc-50 has-[:checked]:border-zinc-900 has-[:checked]:bg-zinc-900/5"
                        >
                          <input
                            type="radio"
                            name="priority"
                            value={opt.value}
                            checked={form.priority === opt.value}
                            onChange={() => updateField('priority', opt.value)}
                            className="accent-zinc-900"
                          />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </div>

                {activeCategories.length > 0 && (
                  <div className="max-w-xs space-y-1">
                    <Label htmlFor="sr-categoryId">Service Category</Label>
                    <Select
                      id="sr-categoryId"
                      name="category_id"
                      value={form.categoryId}
                      onChange={(e) => updateField('categoryId', e.target.value)}
                    >
                      <option value="">None (general service)</option>
                      {activeCategories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
              </fieldset>
            </CardContent>
          </Card>

          {/* Section 2: Customer & Site Details */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle>Customer, PO &amp; Site Details</CardTitle>
              <CardDescription>
                Select a customer/site or enter a Site / ATM ID and click Lookup to auto-fill.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <fieldset className="space-y-3.5">
                <legend className="sr-only">Customer, PO, and Site Details</legend>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <Label htmlFor="sr-customerId">Customer</Label>
                    <Select
                      id="sr-customerId"
                      name="customer_id"
                      value={form.customerId}
                      onChange={(e) => handleCustomerChange(e.target.value)}
                    >
                      <option value="">Select customer (or leave unresolved)</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.company ? `${c.company} (${c.name})` : c.name}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="sr-poNumber">PO Number</Label>
                    <Input
                      id="sr-poNumber"
                      name="po_number"
                      list="sr-po-list"
                      value={form.poNumber}
                      onChange={(e) => updateField('poNumber', e.target.value)}
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder="Select or type PO number"
                    />
                    <datalist id="sr-po-list">
                      {poSuggestions.map((po) => (
                        <option key={po} value={po} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                  <div className="sm:col-span-2 space-y-1">
                    <Label htmlFor="sr-siteCode">
                      Site / ATM ID <span aria-hidden="true" className="text-rose-600">*</span>
                    </Label>
                    <Input
                      id="sr-siteCode"
                      name="site_code"
                      list="sr-site-list"
                      value={form.siteCode}
                      onChange={(e) => updateField('siteCode', e.target.value)}
                      onBlur={() => handleBlur('siteCode')}
                      required
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      aria-invalid={touched.siteCode && errors.siteCode ? 'true' : 'false'}
                      aria-describedby={errId('siteCode')}
                      placeholder="e.g., SBIN001234 or site code"
                      error={touched.siteCode ? errors.siteCode : undefined}
                    />
                    <datalist id="sr-site-list">
                      {matchingCustomerSites.map((s) => (
                        <option key={s.id} value={s.site_code}>
                          {s.site_name} {s.city_name ? `(${s.city_name})` : ''}
                        </option>
                      ))}
                    </datalist>
                    {touched.siteCode && errors.siteCode && (
                      <span id="sr-siteCode-err" className="sr-only">
                        {errors.siteCode}
                      </span>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleLookupAtmClick}
                    disabled={siteLookupLoading}
                    className="h-8"
                  >
                    {siteLookupLoading ? (
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <Search className="w-3.5 h-3.5 mr-1.5" />
                    )}
                    Lookup Site
                  </Button>
                </div>

                {atmLookupMessage && (
                  <p className="text-[11px] text-zinc-600 flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <span>{atmLookupMessage}</span>
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <Label htmlFor="sr-bankName">
                      Bank Name <span aria-hidden="true" className="text-rose-600">*</span>
                    </Label>
                    <Input
                      id="sr-bankName"
                      name="bank_name"
                      value={form.bankName}
                      onChange={(e) => updateField('bankName', e.target.value)}
                      onBlur={() => handleBlur('bankName')}
                      required
                      aria-invalid={touched.bankName && errors.bankName ? 'true' : 'false'}
                      aria-describedby={errId('bankName')}
                      placeholder="Bank or end user name"
                      error={touched.bankName ? errors.bankName : undefined}
                    />
                    {touched.bankName && errors.bankName && (
                      <span id="sr-bankName-err" className="sr-only">
                        {errors.bankName}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="sr-branchName">
                      Branch <span aria-hidden="true" className="text-rose-600">*</span>
                    </Label>
                    {branches.length > 0 ? (
                      <>
                        <Input
                          id="sr-branchName"
                          name="branch_name"
                          list="sr-branch-list"
                          value={form.branchName}
                          onChange={(e) => updateField('branchName', e.target.value)}
                          onBlur={() => handleBlur('branchName')}
                          required
                          aria-invalid={touched.branchName && errors.branchName ? 'true' : 'false'}
                          aria-describedby={errId('branchName')}
                          placeholder="Select or type branch"
                          error={touched.branchName ? errors.branchName : undefined}
                        />
                        <datalist id="sr-branch-list">
                          {branches.map((b) => (
                            <option key={b.id} value={b.name} />
                          ))}
                        </datalist>
                      </>
                    ) : (
                      <Input
                        id="sr-branchName"
                        name="branch_name"
                        value={form.branchName}
                        onChange={(e) => updateField('branchName', e.target.value)}
                        onBlur={() => handleBlur('branchName')}
                        required
                        aria-invalid={touched.branchName && errors.branchName ? 'true' : 'false'}
                        aria-describedby={errId('branchName')}
                        placeholder="Servicing branch"
                        error={touched.branchName ? errors.branchName : undefined}
                      />
                    )}
                    {touched.branchName && errors.branchName && (
                      <span id="sr-branchName-err" className="sr-only">
                        {errors.branchName}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="sr-stateName">State</Label>
                    <Input
                      id="sr-stateName"
                      name="state_name"
                      value={form.stateName}
                      onChange={(e) => updateField('stateName', e.target.value)}
                      autoComplete="address-level1"
                      placeholder="State"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="sr-cityName">City / District</Label>
                    <Input
                      id="sr-cityName"
                      name="city_name"
                      value={form.cityName}
                      onChange={(e) => updateField('cityName', e.target.value)}
                      autoComplete="address-level2"
                      placeholder="City"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="sr-areaName">Area / Landmark</Label>
                    <Input
                      id="sr-areaName"
                      name="area_name"
                      value={form.areaName}
                      onChange={(e) => updateField('areaName', e.target.value)}
                      placeholder="Area or landmark"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="sr-pincode">Pin Code</Label>
                    <Input
                      id="sr-pincode"
                      name="pincode"
                      type="text"
                      inputMode="numeric"
                      autoComplete="postal-code"
                      maxLength={10}
                      value={form.pincode}
                      onChange={(e) => updateField('pincode', e.target.value)}
                      placeholder="e.g., 400001"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="sr-address">
                    Address <span aria-hidden="true" className="text-rose-600">*</span>
                  </Label>
                  <textarea
                    id="sr-address"
                    name="address"
                    rows={3}
                    autoComplete="street-address"
                    required
                    value={form.address}
                    onChange={(e) => updateField('address', e.target.value)}
                    onBlur={() => handleBlur('address')}
                    aria-invalid={touched.address && errors.address ? 'true' : 'false'}
                    aria-describedby={errId('address')}
                    placeholder="Full street address of the site"
                    className={`w-full rounded-none border-0 border-b bg-transparent px-1 py-1.5 text-xs placeholder:text-zinc-400 focus:outline-hidden focus:ring-0 transition-colors ${
                      touched.address && errors.address
                        ? 'border-rose-500 focus:border-rose-600'
                        : 'border-zinc-300 focus:border-zinc-900'
                    }`}
                  />
                  {touched.address && errors.address && (
                    <p id="sr-address-err" className="text-[11px] text-rose-600">
                      {errors.address}
                    </p>
                  )}
                </div>
              </fieldset>
            </CardContent>
          </Card>

          {/* Section 3: Problem Details */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle>Problem Description</CardTitle>
              <CardDescription>
                Choose a standard issue preset and add diagnostic details.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3.5">
              <fieldset className="space-y-3.5">
                <legend className="sr-only">Problem Description</legend>

                <div className="max-w-sm space-y-1">
                  <Label htmlFor="sr-problemPreset">
                    Problem <span aria-hidden="true" className="text-rose-600">*</span>
                  </Label>
                  <Select
                    id="sr-problemPreset"
                    name="problem_preset"
                    required
                    value={form.problemPreset}
                    onChange={(e) => handleProblemPresetChange(e.target.value)}
                    onBlur={() => handleBlur('problemPreset')}
                    aria-invalid={touched.problemPreset && errors.problemPreset ? 'true' : 'false'}
                    aria-describedby={errId('problemPreset')}
                  >
                    <option value="">Select problem...</option>
                    {PROBLEM_PRESETS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </Select>
                  {touched.problemPreset && errors.problemPreset && (
                    <p id="sr-problemPreset-err" className="text-[11px] text-rose-600">
                      {errors.problemPreset}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label htmlFor="sr-problemDescription">
                    Detailed Problem Remarks <span aria-hidden="true" className="text-rose-600">*</span>
                  </Label>
                  <textarea
                    id="sr-problemDescription"
                    name="problem_description"
                    rows={3}
                    required
                    value={form.problemDescription}
                    onChange={(e) => updateField('problemDescription', e.target.value)}
                    onBlur={() => handleBlur('problemDescription')}
                    aria-invalid={
                      touched.problemDescription && errors.problemDescription ? 'true' : 'false'
                    }
                    aria-describedby={errId('problemDescription')}
                    placeholder="Describe alarm codes, UPS load, battery symptoms, or site observations..."
                    className={`w-full rounded-none border-0 border-b bg-transparent px-1 py-1.5 text-xs placeholder:text-zinc-400 focus:outline-hidden focus:ring-0 transition-colors ${
                      touched.problemDescription && errors.problemDescription
                        ? 'border-rose-500 focus:border-rose-600'
                        : 'border-zinc-300 focus:border-zinc-900'
                    }`}
                  />
                  {touched.problemDescription && errors.problemDescription && (
                    <p id="sr-problemDescription-err" className="text-[11px] text-rose-600">
                      {errors.problemDescription}
                    </p>
                  )}
                </div>
              </fieldset>
            </CardContent>
          </Card>

          {/* Section 4: Contact & Notifications */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle>Contact &amp; Notifications</CardTitle>
              <CardDescription>
                Site caller details plus optional WhatsApp and CC email notifications.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <fieldset className="space-y-3.5">
                <legend className="sr-only">Contact and Notification Settings</legend>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <Label htmlFor="sr-contactName">
                      Contact Person <span aria-hidden="true" className="text-rose-600">*</span>
                    </Label>
                    <Input
                      id="sr-contactName"
                      name="contact_name"
                      autoComplete="name"
                      maxLength={80}
                      required
                      value={form.contactName}
                      onChange={(e) => updateField('contactName', e.target.value)}
                      onBlur={() => handleBlur('contactName')}
                      aria-invalid={touched.contactName && errors.contactName ? 'true' : 'false'}
                      aria-describedby={errId('contactName')}
                      placeholder="Caller name"
                      error={touched.contactName ? errors.contactName : undefined}
                    />
                    {touched.contactName && errors.contactName && (
                      <span id="sr-contactName-err" className="sr-only">
                        {errors.contactName}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="sr-contactPhone">
                      Contact Phone <span aria-hidden="true" className="text-rose-600">*</span>
                    </Label>
                    <Input
                      id="sr-contactPhone"
                      name="contact_phone"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel"
                      maxLength={15}
                      required
                      value={form.contactPhone}
                      onChange={(e) => updateField('contactPhone', e.target.value)}
                      onBlur={() => handleBlur('contactPhone')}
                      aria-invalid={touched.contactPhone && errors.contactPhone ? 'true' : 'false'}
                      aria-describedby={errId('contactPhone')}
                      placeholder="10-digit mobile number"
                      error={touched.contactPhone ? errors.contactPhone : undefined}
                    />
                    {touched.contactPhone && errors.contactPhone && (
                      <span id="sr-contactPhone-err" className="sr-only">
                        {errors.contactPhone}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="sr-contactEmail">
                      Email <span aria-hidden="true" className="text-rose-600">*</span>
                    </Label>
                    <Input
                      id="sr-contactEmail"
                      name="contact_email"
                      type="email"
                      autoComplete="email"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                      value={form.contactEmail}
                      onChange={(e) => updateField('contactEmail', e.target.value)}
                      onBlur={() => handleBlur('contactEmail')}
                      aria-invalid={touched.contactEmail && errors.contactEmail ? 'true' : 'false'}
                      aria-describedby={errId('contactEmail')}
                      placeholder="caller@company.com"
                      error={touched.contactEmail ? errors.contactEmail : undefined}
                    />
                    {touched.contactEmail && errors.contactEmail && (
                      <span id="sr-contactEmail-err" className="sr-only">
                        {errors.contactEmail}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <input
                        id="sr-sendWhatsapp"
                        type="checkbox"
                        checked={form.sendWhatsapp}
                        onChange={(e) => updateField('sendWhatsapp', e.target.checked)}
                        className="accent-zinc-900"
                      />
                      <Label htmlFor="sr-sendWhatsapp" className="cursor-pointer">
                        WhatsApp Numbers (comma-separated)
                      </Label>
                    </div>
                    <textarea
                      id="sr-whatsappNumbers"
                      name="whatsapp_numbers"
                      rows={2}
                      disabled={!form.sendWhatsapp}
                      value={form.whatsappNumbers}
                      onChange={(e) => updateField('whatsappNumbers', e.target.value)}
                      placeholder="9876543210, 9123456789"
                      className="w-full rounded-none border-0 border-b border-zinc-300 bg-transparent px-1 py-1 text-xs placeholder:text-zinc-400 focus:outline-hidden focus:border-zinc-900 disabled:opacity-50"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <input
                        id="sr-sendEmail"
                        type="checkbox"
                        checked={form.sendEmail}
                        onChange={(e) => updateField('sendEmail', e.target.checked)}
                        className="accent-zinc-900"
                      />
                      <Label htmlFor="sr-sendEmail" className="cursor-pointer">
                        CC Email Addresses (comma-separated)
                      </Label>
                    </div>
                    <textarea
                      id="sr-ccEmails"
                      name="cc_emails"
                      rows={2}
                      disabled={!form.sendEmail}
                      value={form.ccEmails}
                      onChange={(e) => updateField('ccEmails', e.target.value)}
                      placeholder="ops@company.com, helpdesk@company.com"
                      className="w-full rounded-none border-0 border-b border-zinc-300 bg-transparent px-1 py-1 text-xs placeholder:text-zinc-400 focus:outline-hidden focus:border-zinc-900 disabled:opacity-50"
                    />
                  </div>
                </div>

                {/* Legacy approval override fields */}
                <details className="rounded-md border border-zinc-200 px-3 py-2 bg-zinc-50/50">
                  <summary className="text-xs font-medium text-zinc-700 cursor-pointer select-none">
                    Optional Approval Override (Approved By / Reference)
                  </summary>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 pb-1">
                    <div className="space-y-1">
                      <Label htmlFor="sr-approvedBy">Approved By</Label>
                      <Input
                        id="sr-approvedBy"
                        name="approved_by"
                        value={form.approvedBy}
                        onChange={(e) => updateField('approvedBy', e.target.value)}
                        placeholder="Approver name"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="sr-approvalRef">Approval Reference</Label>
                      <Input
                        id="sr-approvalRef"
                        name="approval_ref"
                        value={form.approvalRef}
                        onChange={(e) => updateField('approvalRef', e.target.value)}
                        placeholder="Approval email / reference note"
                      />
                    </div>
                  </div>
                </details>
              </fieldset>
            </CardContent>
          </Card>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={handleReset} disabled={createMutation.isPending}>
              Clear Form
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
              Submit Service Request
            </Button>
          </div>
        </form>

        {/* Right Panel: Site Search & Ticket History (mirrors legacy service1.php right column) */}
        <aside className="lg:col-span-4 space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-1.5">
                <Search className="w-4 h-4 text-zinc-600" />
                Site / ATM Search
              </CardTitle>
              <CardDescription>
                Find a registered site by ATM ID or address to auto-fill the form.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <search>
                <form onSubmit={handleRightSearch} className="space-y-2.5">
                  <div className="space-y-1">
                    <Label htmlFor="sr-search-by">Search By</Label>
                    <Select
                      id="sr-search-by"
                      name="search_by"
                      value={searchBy}
                      onChange={(e) => setSearchBy(e.target.value as 'atmid' | 'add')}
                    >
                      <option value="atmid">Site / Sol / ATM ID</option>
                      <option value="add">Address</option>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="sr-lookup-q">Query</Label>
                    <div className="flex gap-2">
                      <Input
                        id="sr-lookup-q"
                        type="search"
                        value={lookupQuery}
                        onChange={(e) => setLookupQuery(e.target.value)}
                        placeholder={searchBy === 'atmid' ? 'e.g., SBIN001...' : 'Street or city'}
                      />
                      <Button type="submit" size="sm" variant="outline" className="shrink-0 h-8">
                        Search
                      </Button>
                    </div>
                  </div>
                </form>
              </search>

              {metadataQuery.isError && (
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                  Site directory lookup is restricted for your role. You can still enter site details
                  manually in the form.
                </p>
              )}

              {searchSitesQuery.isFetching && (
                <p className="text-xs text-zinc-500 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Searching sites...
                </p>
              )}

              {searchSitesQuery.data && (
                <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                  {searchSitesQuery.data.data.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-2">No matching sites found.</p>
                  ) : (
                    searchSitesQuery.data.data.map((site) => (
                      <button
                        key={site.id}
                        type="button"
                        onClick={() => applySiteRecord(site)}
                        className="w-full text-left rounded-md border border-zinc-200 p-2.5 hover:border-zinc-900 hover:bg-zinc-50 transition-colors cursor-pointer space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-zinc-900 truncate">
                            {site.site_code}
                          </span>
                          <Badge variant="outline">{site.coverage_type}</Badge>
                        </div>
                        <p className="text-[11px] text-zinc-700 truncate flex items-center gap-1">
                          <Building2 className="w-3 h-3 text-zinc-400 shrink-0" />
                          {site.customer_name} &middot; {site.bank_end_user || site.site_name}
                        </p>
                        {(site.city_name || site.address) && (
                          <p className="text-[10px] text-zinc-500 truncate flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-zinc-400 shrink-0" />
                            {site.address || site.city_name}
                          </p>
                        )}
                      </button>
                    ))
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-1.5">
                <History className="w-4 h-4 text-zinc-600" />
                Site Ticket History
              </CardTitle>
              <CardDescription>
                {historySiteCode
                  ? `Recent tickets matching "${historySiteCode}"`
                  : 'Look up or select a Site / ATM ID to check open and repeat calls.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {historyQuery.isFetching && (
                <p className="text-xs text-zinc-500 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking ticket history...
                </p>
              )}

              {historySiteCode && !historyQuery.isFetching && (
                <>
                  {historyAlerts.openCount > 0 && (
                    <div className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900 flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                      <span>
                        <strong>{historyAlerts.openCount}</strong> open ticket(s) already exist for
                        this site. Verify before logging a duplicate call.
                      </span>
                    </div>
                  )}
                  {historyAlerts.yearCount >= 6 && (
                    <div className="rounded-md border border-rose-300 bg-rose-50 px-2.5 py-2 text-[11px] text-rose-900 flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-600" />
                      <span>
                        Chronic alert: {historyAlerts.yearCount} calls logged within the past year.
                      </span>
                    </div>
                  )}
                  {historyAlerts.closedWithin15 > 0 && (
                    <div className="rounded-md border border-rose-200 bg-rose-50/70 px-2.5 py-2 text-[11px] text-rose-800 flex items-start gap-1.5">
                      <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-500" />
                      <span>
                        Repeat call notice: {historyAlerts.closedWithin15} ticket(s) closed within
                        the last 15 days.
                      </span>
                    </div>
                  )}

                  {siteHistoryItems.length === 0 ? (
                    <p className="text-xs text-zinc-500">No prior tickets found for this site.</p>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {siteHistoryItems.map((t) => (
                        <Link
                          key={t.id}
                          to={`/service-requests/tickets?search=${encodeURIComponent(t.ticket_number)}`}
                          className="block rounded-md border border-zinc-200 p-2 hover:border-zinc-900 hover:bg-zinc-50 transition-colors space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-semibold text-zinc-900 truncate">
                              {t.ticket_number}
                            </span>
                            <Badge variant="outline">{t.status}</Badge>
                          </div>
                          <p className="text-[11px] text-zinc-700 truncate">{t.subject}</p>
                          <p className="text-[10px] text-zinc-500">
                            {t.source_channel} &middot; {new Date(t.created_at).toLocaleString('en-IN')}
                          </p>
                        </Link>
                      ))}
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  )
}
