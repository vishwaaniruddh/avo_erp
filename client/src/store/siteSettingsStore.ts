import { create } from 'zustand'
import { siteSettingsApi } from '@/api/services'
import type { SiteSettings } from '@/types'

const STORAGE_KEY = 'avo_site_settings'

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  id: 1,
  site_title: 'AVO ERP',
  site_tagline: 'Enterprise Core',
  app_version: 'v2.0',
  company_name: 'AVO Electro Power',
  company_email: '',
  company_phone: '',
  company_address: '',
  tax_id_label: 'GSTIN',
  tax_id_value: '',
  currency_code: 'INR',
  currency_symbol: '₹',
  currency_locale: 'en-IN',
  date_format: 'dd MMM yyyy',
  timezone: 'Asia/Kolkata',
  fiscal_year_start_month: 4,
  default_tax_rate: 18,
  high_value_order_threshold: 1000,
  support_email: '',
  footer_text: '',
}

function readCachedSettings(): SiteSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      return { ...DEFAULT_SITE_SETTINGS, ...JSON.parse(raw) }
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_SITE_SETTINGS
}

function syncDocumentTitle(s: SiteSettings) {
  if (typeof document !== 'undefined') {
    document.title = s.site_tagline ? `${s.site_title} — ${s.site_tagline}` : s.site_title
  }
}

interface SiteSettingsState {
  settings: SiteSettings
  loaded: boolean
  setSettings: (next: SiteSettings) => void
  loadSettings: () => Promise<SiteSettings | null>
}

const initial = readCachedSettings()
syncDocumentTitle(initial)

let inFlightSettingsLoad: Promise<SiteSettings | null> | null = null

export const useSiteSettingsStore = create<SiteSettingsState>((set, get) => ({
  settings: initial,
  loaded: false,

  setSettings: (next) => {
    const merged = { ...DEFAULT_SITE_SETTINGS, ...next }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(merged))
    } catch {
      // Ignore storage write errors
    }
    syncDocumentTitle(merged)
    set({ settings: merged, loaded: true })
  },

  loadSettings: async () => {
    if (get().loaded) return get().settings
    if (inFlightSettingsLoad) return inFlightSettingsLoad
    inFlightSettingsLoad = (async () => {
      try {
        const data = await siteSettingsApi.get()
        if (data) {
          const merged = { ...DEFAULT_SITE_SETTINGS, ...data }
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(merged))
          } catch {
            // Ignore storage write errors
          }
          syncDocumentTitle(merged)
          set({ settings: merged, loaded: true })
          return merged
        }
      } catch {
        // Keep current cached settings if endpoint temporarily unreachable
      } finally {
        inFlightSettingsLoad = null
      }
      return null
    })()
    return inFlightSettingsLoad
  },
}))
