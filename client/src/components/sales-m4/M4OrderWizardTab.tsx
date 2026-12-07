import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  FileUp,
  MapPin,
  Plus,
  RefreshCw,
  Recycle,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react'
import { customerApi, mastersApi, productApi, salesOrderM4Api } from '@/api/services'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { formatCurrency } from '@/lib/utils'
import { M4_SUPPLY_TYPE_LIST, getSupplyTypeMeta } from './m4Constants'
import type {
  CreditScreeningResult,
  Customer,
  CustomerStateGstin,
  EpcMilestone,
  Order,
  Product,
  SupplyType,
} from '@/types'

import { Select } from '@/components/ui/searchable-select'
interface LineItemDraft {
  product_id: number
  quantity: number
  unit_price: string
  target_site_code: string
  target_site_name: string
}

interface M4OrderWizardTabProps {
  onCreated: (order: Order) => void
}

const DEFAULT_EPC_MILESTONES: EpcMilestone[] = [
  { stage: 'Advance & Design Freeze', percent: 30, trigger_event: 'PO Receipt & CFO Sign-off' },
  { stage: 'Supply Dispatch (Inverter & PV Modules)', percent: 40, trigger_event: 'Waybill & Serial Scan' },
  { stage: 'Site Installation & Earthing', percent: 20, trigger_event: 'Field Completion Cert' },
  { stage: 'Net-Metering & PG Test Handover', percent: 10, trigger_event: 'Final Commissioning' },
]

export function M4OrderWizardTab({ onCreated }: M4OrderWizardTabProps) {
  const queryClient = useQueryClient()
  const baseId = useId()
  const poFileInputRef = useRef<HTMLInputElement | null>(null)

  // SO-01 Supply Type
  const [supplyType, setSupplyType] = useState<SupplyType>('New_Equipment')
  const stMeta = getSupplyTypeMeta(supplyType)

  // SO-03 & SO-04 Header / Consignee / GSTIN
  const [customerId, setCustomerId] = useState<number>(0)
  const [stateId, setStateId] = useState<number>(0)
  const [stateCode, setStateCode] = useState<string>('')
  const [stateName, setStateName] = useState<string>('')
  const [buyerGstin, setBuyerGstin] = useState<string>('')
  const [saveGstinDefault, setSaveGstinDefault] = useState<boolean>(true)
  const [gstinVaultMatch, setGstinVaultMatch] = useState<boolean>(false)

  const [paymentTerms, setPaymentTerms] = useState<string>('100% Against Delivery / 30 Days')
  const [consigneeName, setConsigneeName] = useState<string>('')
  const [consigneeContact, setConsigneeContact] = useState<string>('')
  const [consigneePhone, setConsigneePhone] = useState<string>('')
  const [consigneeCity, setConsigneeCity] = useState<string>('')
  const [consigneeState, setConsigneeState] = useState<string>('')
  const [consigneePincode, setConsigneePincode] = useState<string>('')
  const [consigneeAddress, setConsigneeAddress] = useState<string>('')

  // SO-05 Customer PO Gate
  const [poNumber, setPoNumber] = useState<string>('')
  const [poDate, setPoDate] = useState<string>(() => new Date().toISOString().slice(0, 10))
  const [poFileName, setPoFileName] = useState<string>('')
  const [poFileData, setPoFileData] = useState<string>('')

  // SO-06 Logistics & Installation
  const [deliveryMode, setDeliveryMode] = useState<string>('Site_Delivery')
  const [installationScope, setInstallationScope] = useState<string>('AVO_Scope')

  // SO-07 Items with site mapping
  const [items, setItems] = useState<LineItemDraft[]>([
    { product_id: 0, quantity: 1, unit_price: '', target_site_code: '', target_site_name: '' },
  ])
  const [discountAmount, setDiscountAmount] = useState<string>('0')
  const [notes, setNotes] = useState<string>('')

  // SO-08 Buyback
  const [hasBuyback, setHasBuyback] = useState<boolean>(false)
  const [buybackModel, setBuybackModel] = useState<string>('')
  const [buybackQty, setBuybackQty] = useState<number>(1)
  const [buybackCredit, setBuybackCredit] = useState<string>('0')
  const [buybackNotes, setBuybackNotes] = useState<string>('')

  // SO-09 Solar EPC
  const [isSolarEpc, setIsSolarEpc] = useState<boolean>(false)
  const [epcMilestones, setEpcMilestones] = useState<EpcMilestone[]>(DEFAULT_EPC_MILESTONES)

  // Feedback / Credit
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [recurringNotice, setRecurringNotice] = useState<string | null>(null)
  const [liveCredit, setLiveCredit] = useState<CreditScreeningResult | null>(null)

  const { data: meta } = useQuery({
    queryKey: ['sales-m4', 'metadata'],
    queryFn: () => salesOrderM4Api.getMetadata(),
  })

  const { data: customers = [] } = useQuery<Customer[]>({
    queryKey: ['customers', 'all'],
    queryFn: () => customerApi.getAll({ all: true }) as Promise<Customer[]>,
  })

  const { data: products = [] } = useQuery<Product[]>({
    queryKey: ['products', 'all'],
    queryFn: () => productApi.getAll({ all: true }) as Promise<Product[]>,
  })

  const { data: stateGstins = [] } = useQuery<CustomerStateGstin[]>({
    queryKey: ['sales-m4', 'state-gstins', customerId],
    queryFn: () => salesOrderM4Api.getCustomerStateGstins(customerId),
    enabled: customerId > 0,
  })

  const activeProducts = useMemo(() => products.filter((p) => Number(p.stock_quantity) > 0 || p.id > 0), [products])
  const selectedCustomer = useMemo(() => customers.find((c) => c.id === customerId), [customers, customerId])

  const customerSelectOptions = useMemo(
    () => [
      { value: '0', label: '-- Select Customer --' },
      ...customers.map((c) => ({
        value: String(c.id),
        label: `${c.name}${c.company ? ` (${c.company})` : ''}`,
      })),
    ],
    [customers]
  )

  const stateSelectOptions = useMemo(
    () => [
      { value: '', label: '-- Select State --' },
      ...(meta?.states || []).map((s) => ({
        value: s.code,
        label: `${s.name} (${s.code})`,
      })),
    ],
    [meta?.states]
  )

  const productSelectOptions = useMemo(
    () => [
      { value: '0', label: '-- Select SKU / Product --' },
      ...activeProducts.map((p) => ({
        value: String(p.id),
        label: `${p.sku} — ${p.name} (Stock: ${p.stock_quantity} · ${formatCurrency(p.selling_price)})`,
      })),
    ],
    [activeProducts]
  )

  // Auto-sync Solar EPC flag when supplyType === 'Solar_EPC'
  useEffect(() => {
    if (supplyType === 'Solar_EPC') {
      setIsSolarEpc(true)
    } else if (isSolarEpc && supplyType !== 'New_Equipment') {
      setIsSolarEpc(false)
    }
  }, [supplyType])

  const { data: stateCities = [] } = useQuery({
    queryKey: ['order-cities-by-state', stateId],
    queryFn: () => mastersApi.getCities({ state_id: stateId }),
    enabled: stateId > 0,
  })

  // Auto-populate buyer defaults on customer pick
  useEffect(() => {
    if (!selectedCustomer) return
    setConsigneeName(selectedCustomer.company || selectedCustomer.name)
    setConsigneeContact(selectedCustomer.name)
    setConsigneePhone(selectedCustomer.phone || '')
    setConsigneeCity(selectedCustomer.city_name || '')
    setConsigneeState(selectedCustomer.state_name || '')
    setConsigneePincode(selectedCustomer.pincode || '')
    setConsigneeAddress(selectedCustomer.address || '')

    if (selectedCustomer.state_name && meta?.states?.length) {
      const matched = meta.states.find(
        (s) => s.name.toLowerCase() === String(selectedCustomer.state_name).toLowerCase()
      )
      if (matched) {
        setStateId(matched.id)
        setStateCode(matched.code)
        setStateName(matched.name)
      }
    }
  }, [selectedCustomer?.id])

  // SO-04: Lookup cached GSTIN from customer_state_gstins when stateCode or stateGstins changes
  useEffect(() => {
    if (!customerId || !stateCode) {
      setGstinVaultMatch(false)
      return
    }
    const found = stateGstins.find((g) => g.state_code.toUpperCase() === stateCode.toUpperCase())
    if (found) {
      setBuyerGstin(found.gstin)
      setGstinVaultMatch(true)
    } else {
      setGstinVaultMatch(false)
      if (selectedCustomer?.tax_number && (!stateName || stateName === selectedCustomer.state_name)) {
        setBuyerGstin(selectedCustomer.tax_number)
      }
    }
  }, [customerId, stateCode, stateGstins])

  // Compute live authoritative preview totals
  const totals = useMemo(() => {
    let subtotal = 0
    let tax = 0
    for (const row of items) {
      const prod = products.find((p) => p.id === row.product_id)
      if (!prod || row.quantity <= 0) continue
      const unitPrice = row.unit_price !== '' ? Number(row.unit_price) : Number(prod.selling_price || 0)
      const rate = Number(prod.tax_rate || 18)
      const lineSub = unitPrice * row.quantity
      subtotal += lineSub
      tax += lineSub * (rate / 100)
    }
    const disc = Math.max(0, Number(discountAmount) || 0)
    const rawGrand = Math.max(0, subtotal + tax - disc)
    return {
      subtotal: stMeta.zeroValueOpex ? 0 : subtotal,
      tax: stMeta.zeroValueOpex ? 0 : tax,
      discount: stMeta.zeroValueOpex ? 0 : disc,
      grandTotal: stMeta.zeroValueOpex ? 0 : rawGrand,
      rawCostEstimate: subtotal,
    }
  }, [items, products, discountAmount, stMeta.zeroValueOpex])

  const stockAnalysis = useMemo(() => {
    const requestedByProduct = new Map<number, number>()
    for (const row of items) {
      if (!row.product_id || row.quantity <= 0) continue
      requestedByProduct.set(row.product_id, (requestedByProduct.get(row.product_id) || 0) + Number(row.quantity))
    }
    const shortages: {
      productId: number
      sku: string
      name: string
      available: number
      requested: number
      deficit: number
    }[] = []
    for (const [pid, reqQty] of requestedByProduct.entries()) {
      const prod = products.find((p) => p.id === pid)
      if (!prod) continue
      const avail = Math.max(0, Number(prod.stock_quantity || 0))
      if (reqQty > avail) {
        shortages.push({
          productId: pid,
          sku: prod.sku,
          name: prod.name,
          available: avail,
          requested: reqQty,
          deficit: reqQty - avail,
        })
      }
    }
    return { requestedByProduct, shortages }
  }, [items, products])

  // SO-10: Trigger real-time credit screening when customer, total, or supply type changes
  useEffect(() => {
    if (!customerId) {
      setLiveCredit(null)
      return
    }
    const timer = setTimeout(() => {
      salesOrderM4Api
        .screenCredit({
          customer_id: customerId,
          order_amount: totals.grandTotal,
          supply_type: supplyType,
          is_zero_value_opex: stMeta.zeroValueOpex,
        })
        .then(setLiveCredit)
        .catch(() => {})
    }, 220)
    return () => clearTimeout(timer)
  }, [customerId, totals.grandTotal, supplyType, stMeta.zeroValueOpex])

  const recurringMutation = useMutation({
    mutationFn: () => salesOrderM4Api.generateRecurring(),
    onSuccess: (res) => {
      setRecurringNotice(res.message)
      queryClient.invalidateQueries({ queryKey: ['sales-m4'] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
    },
    onError: (err: any) => {
      setRecurringNotice(err?.response?.data?.message || err.message || 'Recurring generation failed')
    },
  })

  const createMutation = useMutation({
    mutationFn: () =>
      salesOrderM4Api.create({
        supply_type: supplyType,
        customer_id: customerId,
        items: items.map((it) => ({
          product_id: it.product_id,
          quantity: it.quantity,
          unit_price: it.unit_price !== '' ? Number(it.unit_price) : undefined,
          target_site_code: it.target_site_code || undefined,
          target_site_name: it.target_site_name || undefined,
        })),
        discount_amount: Number(discountAmount) || 0,
        place_of_supply_state_id: stateId || undefined,
        place_of_supply_state: stateName || undefined,
        place_of_supply_code: stateCode || undefined,
        buyer_gstin: buyerGstin || undefined,
        save_gstin_default: saveGstinDefault,
        consignee_name: consigneeName,
        consignee_address: consigneeAddress,
        consignee_city: consigneeCity,
        consignee_state: consigneeState || stateName,
        consignee_pincode: consigneePincode,
        consignee_contact: consigneeContact,
        consignee_phone: consigneePhone,
        payment_terms: paymentTerms,
        customer_po_number: poNumber,
        customer_po_date: poDate,
        customer_po_file_name: poFileName,
        customer_po_file_data: poFileData,
        delivery_mode: deliveryMode,
        installation_scope: installationScope,
        has_buyback: hasBuyback,
        buyback_old_equipment_model: buybackModel,
        buyback_qty: buybackQty,
        buyback_scrap_credit: Number(buybackCredit) || 0,
        buyback_notes: buybackNotes,
        is_solar_epc: isSolarEpc || supplyType === 'Solar_EPC',
        epc_milestones: isSolarEpc || supplyType === 'Solar_EPC' ? epcMilestones : undefined,
        is_zero_value_opex: stMeta.zeroValueOpex,
        notes,
      }),
    onSuccess: (created) => {
      setSubmitError(null)
      queryClient.invalidateQueries({ queryKey: ['sales-m4'] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      queryClient.invalidateQueries({ queryKey: ['products'] })
      onCreated(created)
    },
    onError: (err: any) => {
      setSubmitError(err?.response?.data?.message || err.message || 'Failed to process Sales Order')
    },
  })

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setPoFileName(file.name)
    if (file.size <= 350 * 1024) {
      const reader = new FileReader()
      reader.onload = () => setPoFileData(String(reader.result || ''))
      reader.readAsDataURL(file)
    } else {
      setPoFileData(`METADATA_ONLY:${file.name}:${file.size}`)
    }
  }

  const epcPercentSum = epcMilestones.reduce((acc, m) => acc + (Number(m.percent) || 0), 0)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitError(null)
    if (!customerId) {
      setSubmitError('Select a buyer account first.')
      return
    }
    if (stMeta.poRequired && !stateCode) {
      setSubmitError('Select Place of Supply State (SO-03 / SO-04).')
      return
    }
    if (stMeta.poRequired && (!poNumber.trim() || !poFileName.trim())) {
      setSubmitError(`Gate 1.2 Blocked (SO-05): Verified Customer PO Number and PO Attachment are required for ${stMeta.label}.`)
      return
    }
    if (items.some((i) => !i.product_id || i.quantity <= 0)) {
      setSubmitError('Every line item row must have a valid catalog product and quantity >= 1.')
      return
    }
    if ((isSolarEpc || supplyType === 'Solar_EPC') && Math.abs(epcPercentSum - 100) > 0.5) {
      setSubmitError(`Solar EPC milestones must sum to 100% (currently ${epcPercentSum}%).`)
      return
    }
    createMutation.mutate()
  }

  return (
    <div className="space-y-5">
      {/* SO-02 Recurring Synthetic Generator Strip */}
      <Card className="border-emerald-200 bg-emerald-50/40">
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <CalendarClock className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Recurring Contract Synthetic SO Engine (SO-02)
              </h2>
              <p className="text-xs text-slate-600">
                Automatically synthesize monthly billing orders for active Recurring AMC &amp; Rental Opex agreements with Gate 1.4 credit checks.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            className="border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50 shrink-0"
            isLoading={recurringMutation.isPending}
            onClick={() => recurringMutation.mutate()}
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            Generate Monthly Recurring SOs
          </Button>
        </CardContent>
      </Card>

      {recurringNotice && (
        <div role="status" className="text-xs bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg px-3.5 py-2.5 font-medium">
          {recurringNotice}
        </div>
      )}

      {submitError && (
        <div role="status" className="text-xs bg-rose-50 border border-rose-200 text-rose-800 rounded-lg px-3.5 py-2.5 flex items-center gap-2 font-medium">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{submitError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Main Wizard Sections */}
        <div className="lg:col-span-8 space-y-5">
          {/* SO-01 Supply Type Selector */}
          <Card>
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-base">Step 1: Supply Type Classification (SO-01)</CardTitle>
              <CardDescription>Universal Gate 1 entry — supply type governs PO mandate, Zero-Value Opex GL, and EPC CFO checks</CardDescription>
            </CardHeader>
            <CardContent className="p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {M4_SUPPLY_TYPE_LIST.map((opt) => {
                  const selected = supplyType === opt.key
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setSupplyType(opt.key)}
                      className={`text-left p-3 rounded-lg border transition-all cursor-pointer ${
                        selected
                          ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                          : 'border-slate-200 bg-white hover:border-slate-400 text-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold">{opt.label}</span>
                        {opt.zeroValueOpex && (
                          <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase ${selected ? 'bg-white/20 text-white' : 'bg-purple-100 text-purple-800'}`}>
                            ₹0 Opex
                          </span>
                        )}
                      </div>
                      <p className={`text-[11px] mt-1 leading-snug ${selected ? 'text-slate-300' : 'text-slate-500'}`}>
                        {opt.tagline}
                      </p>
                    </button>
                  )
                })}
              </div>
            </CardContent>
          </Card>

          {/* SO-03 / SO-04 / SO-05 / SO-06 Customer, GSTIN Vault, Consignee & PO Gate */}
          <Card>
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-base flex items-center gap-2">
                <Building2 className="w-4 h-4 text-slate-700" />
                Step 2: Buyer GSTIN Vault, Consignee &amp; Customer PO Gate (SO-03..SO-06)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-5">
              {/* Buyer & State GSTIN Vault */}
              <fieldset className="space-y-3">
                <legend className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Billing Entity &amp; Place of Supply (SO-04)
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <Label htmlFor={`${baseId}-cust`}>Customer Account *</Label>
                    <Select
                      id={`${baseId}-cust`}
                      value={customerId}
                      options={customerSelectOptions}
                      onChange={(e) => setCustomerId(Number(e.target.value))}
                      className="w-full h-8 text-xs border-b border-zinc-300 bg-transparent focus:outline-none focus:border-zinc-900"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor={`${baseId}-state`}>Place of Supply State *</Label>
                    <Select
                      id={`${baseId}-state`}
                      value={stateCode}
                      options={stateSelectOptions}
                      onChange={(e) => {
                        const code = e.target.value
                        const found = meta?.states?.find((s) => s.code === code)
                        setStateCode(code)
                        setStateName(found?.name || '')
                        setStateId(found?.id || 0)
                        setConsigneeState(found?.name || '')
                        setConsigneeCity('')
                      }}
                      className="w-full h-8 text-xs border-b border-zinc-300 bg-transparent focus:outline-none focus:border-zinc-900"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <Label htmlFor={`${baseId}-gstin`}>Buyer State GSTIN</Label>
                      {gstinVaultMatch && (
                        <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                          Auto-filled from Vault
                        </span>
                      )}
                    </div>
                    <Input
                      id={`${baseId}-gstin`}
                      value={buyerGstin}
                      onChange={(e) => setBuyerGstin(e.target.value.toUpperCase())}
                      placeholder="e.g., 27AABCU9603R1ZM"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                    />
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-600 pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveGstinDefault}
                        onChange={(e) => setSaveGstinDefault(e.target.checked)}
                      />
                      <span>Cache GSTIN for this state (SO-04)</span>
                    </label>
                  </div>
                </div>
              </fieldset>

              {/* Consignee Details */}
              <fieldset className="space-y-3 pt-2 border-t border-slate-100">
                <legend className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Consignee Shipping &amp; Commercial Terms (SO-03, SO-06)
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <Label htmlFor={`${baseId}-cname`}>Consignee / Recipient Name</Label>
                    <Input
                      id={`${baseId}-cname`}
                      value={consigneeName}
                      onChange={(e) => setConsigneeName(e.target.value)}
                      placeholder="Site / Receiving Entity"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${baseId}-ccontact`}>Site Contact Person</Label>
                    <Input
                      id={`${baseId}-ccontact`}
                      value={consigneeContact}
                      onChange={(e) => setConsigneeContact(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${baseId}-cphone`}>Site Phone</Label>
                    <Input
                      id={`${baseId}-cphone`}
                      type="tel"
                      value={consigneePhone}
                      onChange={(e) => setConsigneePhone(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${baseId}-ccity`}>City</Label>
                    <Select
                      id={`${baseId}-ccity`}
                      value={consigneeCity}
                      disabled={stateId <= 0}
                      onChange={(e) => setConsigneeCity(e.target.value)}
                      options={[
                        { value: '', label: stateId > 0 ? 'Select City...' : 'Select Place of Supply State First...' },
                        ...(consigneeCity && !stateCities.some((c) => c.name.toLowerCase() === consigneeCity.toLowerCase())
                          ? [{ value: consigneeCity, label: consigneeCity }]
                          : []),
                        ...stateCities.map((c) => ({ value: c.name, label: c.name })),
                      ]}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${baseId}-cpin`}>Pincode</Label>
                    <Input
                      id={`${baseId}-cpin`}
                      inputMode="numeric"
                      maxLength={10}
                      value={consigneePincode}
                      onChange={(e) => setConsigneePincode(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${baseId}-terms`}>Payment Terms</Label>
                    <Input
                      id={`${baseId}-terms`}
                      value={paymentTerms}
                      onChange={(e) => setPaymentTerms(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${baseId}-dmode`}>Delivery Mode (SO-06)</Label>
                    <Select
                      id={`${baseId}-dmode`}
                      value={deliveryMode}
                      onChange={(e) => setDeliveryMode(e.target.value)}
                      className="w-full h-8 text-xs border-b border-zinc-300 bg-transparent focus:outline-none focus:border-zinc-900"
                    >
                      <option value="Site_Delivery">Site Delivery (Doorstep)</option>
                      <option value="Branch_Pickup">Customer Branch Pickup</option>
                      <option value="Customer_Warehouse">Buyer Central Warehouse</option>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${baseId}-iscope`}>Installation Scope (SO-06)</Label>
                    <Select
                      id={`${baseId}-iscope`}
                      value={installationScope}
                      onChange={(e) => setInstallationScope(e.target.value)}
                      className="w-full h-8 text-xs border-b border-zinc-300 bg-transparent focus:outline-none focus:border-zinc-900"
                    >
                      <option value="AVO_Scope">AVO Field Commissioning Scope</option>
                      <option value="Buyer_Scope">Buyer / SI Self-Installation</option>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${baseId}-caddr`}>Consignee Delivery Address</Label>
                    <textarea
                      id={`${baseId}-caddr`}
                      rows={2}
                      value={consigneeAddress}
                      onChange={(e) => setConsigneeAddress(e.target.value)}
                      className="w-full px-1 py-1 text-xs focus:outline-none focus:border-zinc-900"
                    />
                  </div>
                </div>
              </fieldset>

              {/* Gate 1.2 Customer PO Verification */}
              <fieldset className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <legend className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Gate 1.2 Verified Customer PO Mandate (SO-05)
                  </legend>
                  {!stMeta.poRequired ? (
                    <Badge variant="info">Branch Transfer — PO Exempt</Badge>
                  ) : poNumber.trim() && poFileName.trim() ? (
                    <Badge variant="success">Gate 1.2 Verified</Badge>
                  ) : (
                    <Badge variant="warning">PO &amp; Attachment Mandatory</Badge>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                  <div className="space-y-1">
                    <Label htmlFor={`${baseId}-ponum`}>
                      Customer PO Number {stMeta.poRequired ? '*' : '(Optional)'}
                    </Label>
                    <Input
                      id={`${baseId}-ponum`}
                      value={poNumber}
                      onChange={(e) => setPoNumber(e.target.value)}
                      placeholder={stMeta.poRequired ? 'e.g., PO/2026-27/0892' : 'Auto-generated if blank'}
                      autoCorrect="off"
                      spellCheck={false}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${baseId}-podate`}>PO Date</Label>
                    <Input
                      id={`${baseId}-podate`}
                      type="date"
                      value={poDate}
                      onChange={(e) => setPoDate(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${baseId}-pofile`}>
                      Upload Signed PO Document {stMeta.poRequired ? '*' : ''}
                    </Label>
                    <div className="relative flex items-center gap-2">
                      <button
                        type="button"
                        id={`${baseId}-pofile`}
                        onClick={() => poFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-medium cursor-pointer"
                      >
                        <FileUp className="w-3.5 h-3.5 text-slate-700" />
                        <span className="truncate max-w-[160px]">
                          {poFileName || 'Attach PO PDF / Img'}
                        </span>
                      </button>
                      <input
                        ref={poFileInputRef}
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp"
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                    </div>
                  </div>
                </div>
              </fieldset>
            </CardContent>
          </Card>

          {/* SO-07 Line Items with Site / Location Mapping */}
          <Card>
            <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-slate-700" />
                  Step 3: Equipment Line Items &amp; Site Allocation Mapping (SO-07)
                </CardTitle>
                <CardDescription>
                  Map each line item to a target customer site code/branch so FAT and dispatch teams route accurately
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    { product_id: 0, quantity: 1, unit_price: '', target_site_code: '', target_site_name: '' },
                  ])
                }
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                Add Item Row
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-800 text-slate-200 uppercase text-[11px]">
                    <tr>
                      <th className="px-3 py-2.5">Product (Catalog Pool)</th>
                      <th className="px-3 py-2.5 w-20">Qty</th>
                      <th className="px-3 py-2.5 w-28">Unit Price</th>
                      <th className="px-3 py-2.5 w-32">Site Code</th>
                      <th className="px-3 py-2.5">Site / Branch Name</th>
                      <th className="px-3 py-2.5 text-right w-28">Line Est.</th>
                      <th className="px-2 py-2.5 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((row, idx) => {
                      const prod = products.find((p) => p.id === row.product_id)
                      const catalogPrice = prod ? Number(prod.selling_price || 0) : 0
                      const effPrice =
                        row.unit_price !== ''
                          ? Number(row.unit_price)
                          : catalogPrice
                      const assetVal = effPrice * (row.quantity || 0)
                      const lineVal = stMeta.zeroValueOpex ? 0 : assetVal
                      const availableStock = prod ? Math.max(0, Number(prod.stock_quantity || 0)) : null
                      const totalReqForProd = row.product_id
                        ? stockAnalysis.requestedByProduct.get(row.product_id) || Number(row.quantity || 0)
                        : 0
                      const isStockShort = Boolean(prod && availableStock !== null && totalReqForProd > availableStock)
                      const stockDeficit = isStockShort && availableStock !== null ? totalReqForProd - availableStock : 0

                      return (
                        <tr key={idx} className={`${isStockShort ? 'bg-rose-50/75' : 'bg-white'} align-top`}>
                          <td className="px-3 py-2 min-w-[210px] max-w-[255px]">
                            <Select
                              aria-label={`Product line ${idx + 1}`}
                              value={row.product_id}
                              options={productSelectOptions}
                              onChange={(e) => {
                                const pid = Number(e.target.value)
                                const chosen = products.find((p) => p.id === pid)
                                setItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx
                                      ? {
                                          ...it,
                                          product_id: pid,
                                          unit_price: chosen ? String(chosen.selling_price) : '',
                                        }
                                      : it
                                  )
                                )
                              }}
                              className="w-full h-8 text-xs border-b border-zinc-300 bg-transparent focus:outline-none"
                            />
                            {isStockShort && prod && (
                              <div className="text-[10px] font-semibold text-rose-600 mt-0.5">
                                Insufficient stock: Available {availableStock}, Requested {totalReqForProd} (Short by {stockDeficit})
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 min-w-[92px]">
                            <Input
                              aria-label={`Quantity line ${idx + 1}`}
                              type="number"
                              min={1}
                              value={row.quantity}
                              className={
                                isStockShort
                                  ? 'h-8 text-xs min-w-[58px] text-center border-rose-500 text-rose-700 font-bold bg-white focus:border-rose-600'
                                  : 'h-8 text-xs min-w-[58px] text-center'
                              }
                              onChange={(e) =>
                                setItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx ? { ...it, quantity: Math.max(1, Number(e.target.value) || 1) } : it
                                  )
                                )
                              }
                            />
                            {prod && availableStock !== null && (
                              <div
                                className={`text-[10px] mt-0.5 text-center whitespace-nowrap font-medium ${
                                  isStockShort ? 'text-rose-600 font-bold' : 'text-emerald-700'
                                }`}
                              >
                                {isStockShort ? `Short: ${stockDeficit} (Avail: ${availableStock})` : `Avail: ${availableStock}`}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 min-w-[120px]">
                            <Input
                              aria-label={`Unit price line ${idx + 1}`}
                              type="number"
                              min={0}
                              step="0.01"
                              disabled={stMeta.zeroValueOpex}
                              value={stMeta.zeroValueOpex ? '0' : row.unit_price}
                              className="h-8 text-xs min-w-[92px] font-mono"
                              onChange={(e) =>
                                setItems((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, unit_price: e.target.value } : it))
                                )
                              }
                            />
                            {stMeta.zeroValueOpex && prod && (
                              <div className="text-[10px] text-purple-700 mt-0.5 whitespace-nowrap">
                                Cat: {formatCurrency(catalogPrice)} (₹0 Opex)
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 min-w-[105px]">
                            <Input
                              aria-label={`Site code line ${idx + 1}`}
                              value={row.target_site_code}
                              placeholder="SITE-MH-01"
                              className="h-8 text-xs min-w-[85px]"
                              onChange={(e) =>
                                setItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx ? { ...it, target_site_code: e.target.value.toUpperCase() } : it
                                  )
                                )
                              }
                            />
                          </td>
                          <td className="px-3 py-2 min-w-[140px]">
                            <Input
                              aria-label={`Site name line ${idx + 1}`}
                              value={row.target_site_name}
                              placeholder="Site / Branch Name"
                              className="h-8 text-xs min-w-[115px]"
                              onChange={(e) =>
                                setItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx ? { ...it, target_site_name: e.target.value } : it
                                  )
                                )
                              }
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-semibold text-slate-900 min-w-[105px] whitespace-nowrap pt-3">
                            <div>{formatCurrency(lineVal)}</div>
                            {stMeta.zeroValueOpex && assetVal > 0 && (
                              <div className="text-[10px] font-normal text-purple-700">
                                Asset: {formatCurrency(assetVal)}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-2 text-center pt-2.5">
                            {items.length > 1 && (
                              <button
                                type="button"
                                aria-label="Remove item row"
                                onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                                className="text-rose-500 hover:text-rose-700 p-1 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {stockAnalysis.shortages.length > 0 && (
                <div className="mx-4 mt-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-bold text-rose-900">
                      Insufficient Stock on {stockAnalysis.shortages.length}{' '}
                      {stockAnalysis.shortages.length === 1 ? 'Item' : 'Items'}
                    </div>
                    <div className="text-[11px] text-rose-700">
                      {stockAnalysis.shortages
                        .map(
                          (s) =>
                            `${s.sku}: Available ${s.available}, Requested ${s.requested} (Deficit: ${s.deficit})`
                        )
                        .join(' · ')}
                    </div>
                  </div>
                </div>
              )}

              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-100">
                <div className="space-y-1">
                  <Label htmlFor={`${baseId}-disc`}>Commercial Discount (Flat ₹)</Label>
                  <Input
                    id={`${baseId}-disc`}
                    type="number"
                    min={0}
                    disabled={stMeta.zeroValueOpex}
                    value={stMeta.zeroValueOpex ? '0' : discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`${baseId}-notes`}>Order Special Instructions</Label>
                  <Input
                    id={`${baseId}-notes`}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Dispatch instruction / warranty rider..."
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* SO-08 Reverse Logistics Buyback & SO-09 Solar EPC Milestones */}
          <Card>
            <CardContent className="p-4 space-y-4">
              {/* SO-08 Buyback Toggle */}
              <div className="space-y-3">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasBuyback}
                    onChange={(e) => setHasBuyback(e.target.checked)}
                  />
                  <Recycle className="w-4 h-4 text-teal-600" />
                  <span>Include Reverse Logistics / Old UPS &amp; Battery Buyback Commitment (SO-08)</span>
                </label>

                {hasBuyback && (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-teal-50/50 border border-teal-200 rounded-lg p-3">
                    <div className="space-y-1 sm:col-span-2">
                      <Label htmlFor={`${baseId}-bbmodel`}>Old Equipment Model / kVA Rating *</Label>
                      <Input
                        id={`${baseId}-bbmodel`}
                        value={buybackModel}
                        onChange={(e) => setBuybackModel(e.target.value)}
                        placeholder="e.g., Legacy 15 kVA Online UPS + 16x100Ah SMF"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`${baseId}-bbqty`}>Buyback Qty</Label>
                      <Input
                        id={`${baseId}-bbqty`}
                        type="number"
                        min={1}
                        value={buybackQty}
                        onChange={(e) => setBuybackQty(Math.max(1, Number(e.target.value) || 1))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`${baseId}-bbcred`}>Est. Scrap Credit (₹)</Label>
                      <Input
                        id={`${baseId}-bbcred`}
                        type="number"
                        min={0}
                        value={buybackCredit}
                        onChange={(e) => setBuybackCredit(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* SO-09 Solar EPC Milestone Payment Schedule */}
              <div className="space-y-3 pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isSolarEpc || supplyType === 'Solar_EPC'}
                      disabled={supplyType === 'Solar_EPC'}
                      onChange={(e) => setIsSolarEpc(e.target.checked)}
                    />
                    <Sun className="w-4 h-4 text-orange-600" />
                    <span>Solar EPC Milestone Billing Schedule — Requires CFO Sign-Off (SO-09)</span>
                  </label>
                  {(isSolarEpc || supplyType === 'Solar_EPC') && (
                    <Badge variant={Math.abs(epcPercentSum - 100) <= 0.5 ? 'success' : 'destructive'}>
                      Milestone Total: {epcPercentSum}%
                    </Badge>
                  )}
                </div>

                {(isSolarEpc || supplyType === 'Solar_EPC') && (
                  <div className="bg-orange-50/50 border border-orange-200 rounded-lg p-3 space-y-2">
                    {epcMilestones.map((ms, mIdx) => (
                      <div key={mIdx} className="grid grid-cols-12 gap-2 items-center">
                        <div className="col-span-5">
                          <Input
                            value={ms.stage}
                            onChange={(e) =>
                              setEpcMilestones((prev) =>
                                prev.map((m, i) => (i === mIdx ? { ...m, stage: e.target.value } : m))
                              )
                            }
                            placeholder="Milestone stage..."
                          />
                        </div>
                        <div className="col-span-2">
                          <Input
                            type="number"
                            min={1}
                            max={100}
                            value={ms.percent}
                            onChange={(e) =>
                              setEpcMilestones((prev) =>
                                prev.map((m, i) => (i === mIdx ? { ...m, percent: Number(e.target.value) || 0 } : m))
                              )
                            }
                          />
                        </div>
                        <div className="col-span-5">
                          <Input
                            value={ms.trigger_event}
                            onChange={(e) =>
                              setEpcMilestones((prev) =>
                                prev.map((m, i) => (i === mIdx ? { ...m, trigger_event: e.target.value } : m))
                              )
                            }
                            placeholder="Trigger event..."
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Sticky Gate 1 Summary & Live SO-10 Credit Screening Meter */}
        <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-4">
          <Card>
            <CardHeader className="bg-slate-800 text-white rounded-t-xl py-3.5">
              <CardTitle className="text-sm font-bold text-white">
                Gate 1 Order Summary &amp; Credit Screening
              </CardTitle>
              <CardDescription className="text-slate-300 text-[11px]">
                Supply Type: {stMeta.label}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-4 space-y-4 text-xs">
              {stMeta.zeroValueOpex && (
                <div className="rounded-lg border border-purple-200 bg-purple-50 p-2.5 text-[11px] text-purple-900">
                  <strong>SO-13 Zero-Value Opex Active:</strong> Physical stock depletes into{' '}
                  <code>so_asset_allocations</code> (est. asset cost value {formatCurrency(totals.rawCostEstimate)}),
                  while commercial invoice value stays <strong>₹0.00</strong>.
                </div>
              )}

              <div className="space-y-1.5 border-b border-slate-100 pb-3">
                <div className="flex justify-between text-slate-600">
                  <span>Taxable Subtotal</span>
                  <span className="font-medium">{formatCurrency(totals.subtotal)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Calculated GST</span>
                  <span className="font-medium">{formatCurrency(totals.tax)}</span>
                </div>
                {totals.discount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span>-{formatCurrency(totals.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-bold text-slate-900 pt-1">
                  <span>Commercial Grand Total</span>
                  <span>{formatCurrency(totals.grandTotal)}</span>
                </div>
              </div>

              {/* SO-10 Live Screening Meter */}
              {liveCredit ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800">Gate 1.4 Credit Screen (SO-10)</span>
                    <Badge
                      variant={
                        liveCredit.requires_cfo_override
                          ? 'destructive'
                          : liveCredit.screening_result === 'Bypassed_Opex'
                            ? 'info'
                            : 'success'
                      }
                    >
                      {liveCredit.screening_result}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="bg-slate-50 rounded p-2">
                      <div className="text-slate-500">Approved Limit</div>
                      <div className="font-bold text-slate-900">{formatCurrency(liveCredit.credit_limit)}</div>
                    </div>
                    <div className="bg-slate-50 rounded p-2">
                      <div className="text-slate-500">Projected Exposure</div>
                      <div className="font-bold text-slate-900">
                        {formatCurrency(liveCredit.projected_exposure)} ({liveCredit.utilization_pct}%)
                      </div>
                    </div>
                    <div className="bg-slate-50 rounded p-2 col-span-2 flex justify-between items-center">
                      <span className="text-slate-500">Overdue Unpaid Invoices:</span>
                      <span
                        className={`font-bold ${
                          liveCredit.overdue_amount > 0 ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {formatCurrency(liveCredit.overdue_amount)} ({liveCredit.overdue_invoice_count})
                      </span>
                    </div>
                  </div>

                  {liveCredit.requires_cfo_override ? (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-[11px] text-rose-800 flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        <strong>Will Trigger Hold:</strong> {liveCredit.blocking_reason} Submitting creates the SO in{' '}
                        <code>ON_HOLD</code> pending CFO SHA-256 override.
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-[11px] text-emerald-800 flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Gate 1.4 cleared — submitting automatically releases SO, depletes inventory, and enqueues Tally Prime XML voucher.
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-slate-400 text-[11px] italic flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Select a Customer to run live Gate 1.4 Credit &amp; Overdue screening.
                </div>
              )}

              {stockAnalysis.shortages.length > 0 && (
                <div className="rounded-lg border border-rose-300 bg-rose-50 p-2.5 text-[11px] text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-bold text-rose-900">Insufficient Stock Warning</div>
                    {stockAnalysis.shortages.map((s) => (
                      <div key={s.productId}>
                        <strong>{s.sku}</strong>: Avail {s.available}, Req {s.requested} (Deficit: {s.deficit})
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <Button type="submit" className="w-full" isLoading={createMutation.isPending}>
                <CheckCircle2 className="w-4 h-4 mr-1.5" />
                Submit &amp; Execute Gate 1 Validation
              </Button>
            </CardContent>
          </Card>
        </div>
      </form>
    </div>
  )
}
