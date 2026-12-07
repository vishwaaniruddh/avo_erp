import { useEffect, useId, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Coins,
  Globe,
  RotateCcw,
  Save,
  Settings,
  SlidersHorizontal,
} from 'lucide-react'
import { mastersApi, siteSettingsApi } from '@/api/services'
import { useSiteSettingsStore } from '@/store/siteSettingsStore'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatCurrency } from '@/lib/utils'
import type { CountryMaster, SiteSettings } from '@/types'

import { Select } from '@/components/ui/searchable-select'
const CURRENCY_META: Record<string, { symbol: string; locale: string }> = {
  INR: { symbol: '₹', locale: 'en-IN' },
  USD: { symbol: '$', locale: 'en-US' },
  EUR: { symbol: '€', locale: 'de-DE' },
  GBP: { symbol: '£', locale: 'en-GB' },
  AED: { symbol: 'د.إ', locale: 'en-AE' },
  SGD: { symbol: 'S$', locale: 'en-SG' },
  JPY: { symbol: '¥', locale: 'ja-JP' },
}

const MONTHS = [
  { value: 1, label: 'January' },
  { value: 2, label: 'February' },
  { value: 3, label: 'March' },
  { value: 4, label: 'April (Indian FY)' },
  { value: 5, label: 'May' },
  { value: 6, label: 'June' },
  { value: 7, label: 'July' },
  { value: 8, label: 'August' },
  { value: 9, label: 'September' },
  { value: 10, label: 'October' },
  { value: 11, label: 'November' },
  { value: 12, label: 'December' },
]

export function SiteSettingsPage() {
  const queryClient = useQueryClient()
  const baseId = useId()
  const { setSettings } = useSiteSettingsStore()

  const [form, setForm] = useState<Partial<SiteSettings>>({})
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const { data: remoteSettings, isLoading } = useQuery<SiteSettings>({
    queryKey: ['site-settings'],
    queryFn: siteSettingsApi.get,
  })

  const { data: countries = [] } = useQuery<CountryMaster[]>({
    queryKey: ['masters-countries'],
    queryFn: () => mastersApi.getCountries(),
  })

  useEffect(() => {
    if (remoteSettings) {
      setForm(remoteSettings)
      setSettings(remoteSettings)
    }
  }, [remoteSettings, setSettings])

  const saveMutation = useMutation({
    mutationFn: (payload: Partial<SiteSettings>) => siteSettingsApi.update(payload),
    onSuccess: (updated) => {
      setSettings(updated)
      setForm(updated)
      queryClient.invalidateQueries({ queryKey: ['site-settings'] })
      setFeedback({
        type: 'success',
        message: `Site settings saved! Active currency is now ${updated.currency_code} (${updated.currency_symbol}) across the ERP.`,
      })
      setTimeout(() => setFeedback(null), 5000)
    },
    onError: (e: any) => {
      setFeedback({
        type: 'error',
        message: e?.response?.data?.message || e?.message || 'Failed to update site settings.',
      })
    },
  })

  const currencyChoices = useMemo(() => {
    const map = new Map<string, { code: string; label: string; symbol: string; locale: string }>()
    for (const c of countries) {
      const code = (c.currency || 'INR').toUpperCase()
      if (!map.has(code)) {
        const meta = CURRENCY_META[code] || { symbol: code, locale: 'en-US' }
        map.set(code, {
          code,
          label: `${c.name} — ${code} (${meta.symbol})`,
          symbol: meta.symbol,
          locale: meta.locale,
        })
      }
    }
    for (const [code, meta] of Object.entries(CURRENCY_META)) {
      if (!map.has(code)) {
        map.set(code, {
          code,
          label: `${code} (${meta.symbol})`,
          symbol: meta.symbol,
          locale: meta.locale,
        })
      }
    }
    return Array.from(map.values())
  }, [countries])

  const livePreview = useMemo(() => {
    return formatCurrency(125430.5, {
      currency: form.currency_code || 'INR',
      locale: form.currency_locale || 'en-IN',
      symbol: form.currency_symbol || '₹',
    })
  }, [form.currency_code, form.currency_locale, form.currency_symbol])

  const updateField = <K extends keyof SiteSettings>(key: K, value: SiteSettings[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const handleReset = () => {
    if (remoteSettings) {
      setForm(remoteSettings)
      setFeedback(null)
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    saveMutation.mutate({
      site_title: form.site_title,
      site_tagline: form.site_tagline,
      app_version: form.app_version,
      company_name: form.company_name,
      company_email: form.company_email || '',
      company_phone: form.company_phone || '',
      company_address: form.company_address || '',
      tax_id_label: form.tax_id_label,
      tax_id_value: form.tax_id_value || '',
      currency_code: form.currency_code,
      currency_symbol: form.currency_symbol,
      currency_locale: form.currency_locale,
      date_format: form.date_format,
      timezone: form.timezone,
      fiscal_year_start_month: Number(form.fiscal_year_start_month || 4),
      default_tax_rate: Number(form.default_tax_rate ?? 18),
      high_value_order_threshold: Number(form.high_value_order_threshold ?? 0),
      support_email: form.support_email || '',
      footer_text: form.footer_text || '',
    })
  }

  if (isLoading && !remoteSettings) {
    return (
      <div className="p-8 text-center text-xs text-zinc-500">
        Loading Superadmin Site Settings from database...
      </div>
    )
  }

  return (
    <div className="space-y-4 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-3.5 px-4 rounded-lg border border-zinc-200 shadow-2xs">
        <div>
          <h1 className="text-sm font-semibold tracking-tight text-zinc-900 flex items-center gap-2">
            <Settings className="w-4 h-4 text-zinc-800" />
            Site &amp; System Configuration
            <span className="text-[10px] font-mono bg-zinc-100 text-zinc-700 px-1.5 py-0.5 rounded border border-zinc-200">
              SUPERADMIN
            </span>
          </h1>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Manage site title, branding, currency formatting, localization, company billing header, and commercial thresholds globally.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleReset} className="h-8 text-xs border-zinc-300">
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            Reset
          </Button>
          <Button
            type="submit"
            form={`${baseId}-settings-form`}
            size="sm"
            disabled={saveMutation.isPending}
            className="h-8 text-xs bg-zinc-900 hover:bg-black text-white"
          >
            <Save className="w-3.5 h-3.5 mr-1.5" />
            {saveMutation.isPending ? 'Saving...' : 'Save Settings'}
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

      <form id={`${baseId}-settings-form`} onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 1. Branding & Application Identity */}
        <Card className="border-zinc-200 shadow-2xs">
          <CardHeader className="pb-3 border-b border-zinc-100">
            <CardTitle className="text-xs font-semibold text-zinc-900 flex items-center gap-2">
              <Globe className="w-4 h-4 text-zinc-700" />
              Site Identity &amp; Branding
            </CardTitle>
            <CardDescription className="text-[11px]">
              Displayed in browser title, login screen, sidebar navigation header, and print headers.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor={`${baseId}-title`} className="text-xs">Site Title *</Label>
                <Input
                  id={`${baseId}-title`}
                  value={form.site_title || ''}
                  onChange={(e) => updateField('site_title', e.target.value)}
                  required
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div>
                <Label htmlFor={`${baseId}-ver`} className="text-xs">Version Badge</Label>
                <Input
                  id={`${baseId}-ver`}
                  value={form.app_version || ''}
                  onChange={(e) => updateField('app_version', e.target.value)}
                  className="h-8 text-xs font-mono mt-1"
                />
              </div>
            </div>
            <div>
              <Label htmlFor={`${baseId}-tag`} className="text-xs">Subtitle / Tagline</Label>
              <Input
                id={`${baseId}-tag`}
                value={form.site_tagline || ''}
                onChange={(e) => updateField('site_tagline', e.target.value)}
                className="h-8 text-xs mt-1"
              />
            </div>
            <div>
              <Label htmlFor={`${baseId}-footer`} className="text-xs">System Footer / Legal Line</Label>
              <Input
                id={`${baseId}-footer`}
                value={form.footer_text || ''}
                onChange={(e) => updateField('footer_text', e.target.value)}
                className="h-8 text-xs mt-1"
              />
            </div>
          </CardContent>
        </Card>

        {/* 2. Currency & Localization */}
        <Card className="border-zinc-200 shadow-2xs">
          <CardHeader className="pb-3 border-b border-zinc-100">
            <CardTitle className="text-xs font-semibold text-zinc-900 flex items-center gap-2">
              <Coins className="w-4 h-4 text-zinc-700" />
              Currency &amp; Regional Formatting
            </CardTitle>
            <CardDescription className="text-[11px]">
              Controls monetary formatting across Dashboard KPIs, Orders, Invoices, Quotations, Products, and Logistics.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4 space-y-3">
            <div>
              <Label htmlFor={`${baseId}-preset`} className="text-xs">Currency Preset (from Countries DB)</Label>
              <Select
                id={`${baseId}-preset`}
                value={form.currency_code || 'INR'}
                onChange={(e) => {
                  const chosen = currencyChoices.find((c) => c.code === e.target.value)
                  if (chosen) {
                    setForm((prev) => ({
                      ...prev,
                      currency_code: chosen.code,
                      currency_symbol: chosen.symbol,
                      currency_locale: chosen.locale,
                    }))
                  }
                }}
                className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1 bg-zinc-50"
              >
                {currencyChoices.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label htmlFor={`${baseId}-ccode`} className="text-xs">ISO Code *</Label>
                <Input
                  id={`${baseId}-ccode`}
                  value={form.currency_code || ''}
                  onChange={(e) => updateField('currency_code', e.target.value.toUpperCase())}
                  maxLength={5}
                  required
                  className="h-8 text-xs font-mono mt-1"
                />
              </div>
              <div>
                <Label htmlFor={`${baseId}-csym`} className="text-xs">Symbol *</Label>
                <Input
                  id={`${baseId}-csym`}
                  value={form.currency_symbol || ''}
                  onChange={(e) => updateField('currency_symbol', e.target.value)}
                  maxLength={8}
                  required
                  className="h-8 text-xs font-mono mt-1"
                />
              </div>
              <div>
                <Label htmlFor={`${baseId}-cloc`} className="text-xs">Number Locale</Label>
                <Input
                  id={`${baseId}-cloc`}
                  value={form.currency_locale || ''}
                  onChange={(e) => updateField('currency_locale', e.target.value)}
                  className="h-8 text-xs font-mono mt-1"
                />
              </div>
            </div>
            <div className="p-2.5 rounded-md bg-zinc-50 border border-zinc-200 flex items-center justify-between text-xs">
              <span className="text-zinc-600">Live Currency Format Preview:</span>
              <strong className="font-mono text-zinc-900 text-sm">{livePreview}</strong>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label htmlFor={`${baseId}-tz`} className="text-xs">Timezone</Label>
                <Input
                  id={`${baseId}-tz`}
                  value={form.timezone || ''}
                  onChange={(e) => updateField('timezone', e.target.value)}
                  className="h-8 text-xs font-mono mt-1"
                />
              </div>
              <div>
                <Label htmlFor={`${baseId}-dfmt`} className="text-xs">Date Pattern</Label>
                <Select
                  id={`${baseId}-dfmt`}
                  value={form.date_format || 'dd MMM yyyy'}
                  onChange={(e) => updateField('date_format', e.target.value)}
                  className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1"
                >
                  <option value="dd MMM yyyy">dd MMM yyyy</option>
                  <option value="dd/MM/yyyy">dd/MM/yyyy</option>
                  <option value="MM/dd/yyyy">MM/dd/yyyy</option>
                  <option value="yyyy-MM-dd">yyyy-MM-dd</option>
                </Select>
              </div>
              <div>
                <Label htmlFor={`${baseId}-fy`} className="text-xs">Fiscal Year Start</Label>
                <Select
                  id={`${baseId}-fy`}
                  value={form.fiscal_year_start_month ?? 4}
                  onChange={(e) => updateField('fiscal_year_start_month', Number(e.target.value))}
                  className="w-full h-8 px-2 text-xs rounded-md border border-zinc-200 mt-1"
                >
                  {MONTHS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 3. Company Profile & Tax Identity */}
        <Card className="border-zinc-200 shadow-2xs">
          <CardHeader className="pb-3 border-b border-zinc-100">
            <CardTitle className="text-xs font-semibold text-zinc-900 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-zinc-700" />
              Organization &amp; Tax Registration
            </CardTitle>
            <CardDescription className="text-[11px]">
              Printed on tax invoices, barcoded delivery challans, and commercial quotations.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4 space-y-3">
            <div>
              <Label htmlFor={`${baseId}-comp`} className="text-xs">Legal Organization Name *</Label>
              <Input
                id={`${baseId}-comp`}
                value={form.company_name || ''}
                onChange={(e) => updateField('company_name', e.target.value)}
                required
                className="h-8 text-xs mt-1"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor={`${baseId}-cmail`} className="text-xs">Billing Email</Label>
                <Input
                  id={`${baseId}-cmail`}
                  type="email"
                  value={form.company_email || ''}
                  onChange={(e) => updateField('company_email', e.target.value)}
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div>
                <Label htmlFor={`${baseId}-cphone`} className="text-xs">Corporate Phone</Label>
                <Input
                  id={`${baseId}-cphone`}
                  value={form.company_phone || ''}
                  onChange={(e) => updateField('company_phone', e.target.value)}
                  className="h-8 text-xs mt-1"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label htmlFor={`${baseId}-taxlbl`} className="text-xs">Tax ID Label</Label>
                <Input
                  id={`${baseId}-taxlbl`}
                  value={form.tax_id_label || ''}
                  onChange={(e) => updateField('tax_id_label', e.target.value)}
                  className="h-8 text-xs mt-1"
                />
              </div>
              <div className="col-span-2">
                <Label htmlFor={`${baseId}-taxval`} className="text-xs">Tax Registration Number</Label>
                <Input
                  id={`${baseId}-taxval`}
                  value={form.tax_id_value || ''}
                  onChange={(e) => updateField('tax_id_value', e.target.value)}
                  className="h-8 text-xs font-mono mt-1"
                />
              </div>
            </div>
            <div>
              <Label htmlFor={`${baseId}-caddr`} className="text-xs">Registered Office Address</Label>
              <textarea
                id={`${baseId}-caddr`}
                rows={2}
                value={form.company_address || ''}
                onChange={(e) => updateField('company_address', e.target.value)}
                className="w-full text-xs p-2 rounded-md border border-zinc-200 mt-1 resize-none"
              />
            </div>
          </CardContent>
        </Card>

        {/* 4. Commercial Defaults & Governance Thresholds */}
        <Card className="border-zinc-200 shadow-2xs">
          <CardHeader className="pb-3 border-b border-zinc-100">
            <CardTitle className="text-xs font-semibold text-zinc-900 flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-zinc-700" />
              Commercial Defaults &amp; Governance
            </CardTitle>
            <CardDescription className="text-[11px]">
              Server-enforced default GST/tax percentage and order approval threshold rules.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor={`${baseId}-dtax`} className="text-xs">Default Tax / GST Rate (%)</Label>
                <Input
                  id={`${baseId}-dtax`}
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  value={form.default_tax_rate ?? 0}
                  onChange={(e) => updateField('default_tax_rate', Number(e.target.value))}
                  className="h-8 text-xs font-mono mt-1"
                />
              </div>
              <div>
                <Label htmlFor={`${baseId}-thresh`} className="text-xs">
                  Order Approval Threshold ({form.currency_symbol || '₹'})
                </Label>
                <Input
                  id={`${baseId}-thresh`}
                  type="number"
                  min="0"
                  step="1"
                  value={form.high_value_order_threshold ?? 0}
                  onChange={(e) => updateField('high_value_order_threshold', Number(e.target.value))}
                  className="h-8 text-xs font-mono mt-1"
                />
              </div>
            </div>
            <div>
              <Label htmlFor={`${baseId}-supmail`} className="text-xs">Support / Helpdesk Email</Label>
              <Input
                id={`${baseId}-supmail`}
                type="email"
                value={form.support_email || ''}
                onChange={(e) => updateField('support_email', e.target.value)}
                className="h-8 text-xs mt-1"
              />
            </div>

            {remoteSettings?.updated_at && (
              <div className="p-2.5 rounded-md bg-zinc-50 border border-zinc-200 text-[11px] text-zinc-600">
                Last saved: <strong className="text-zinc-900">{remoteSettings.updated_at}</strong>
                {remoteSettings.updated_by_name ? ` by ${remoteSettings.updated_by_name}` : ''}
              </div>
            )}
          </CardContent>
        </Card>
      </form>
    </div>
  )
}
