import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"
import { useSiteSettingsStore } from "@/store/siteSettingsStore"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function getCurrencySymbol(): string {
  return useSiteSettingsStore.getState().settings.currency_symbol || '₹'
}

export function getCurrencyCode(): string {
  return useSiteSettingsStore.getState().settings.currency_code || 'INR'
}

const currencyFormatterCache = new Map<string, Intl.NumberFormat>()

export function formatCurrency(
  amount: number | string | null | undefined,
  opts?: { currency?: string; locale?: string; symbol?: string }
): string {
  const numeric = Number(amount ?? 0)
  const safeVal = Number.isFinite(numeric) ? numeric : 0
  const cfg = useSiteSettingsStore.getState().settings
  const currency = opts?.currency || cfg.currency_code || 'INR'
  const locale = opts?.locale || cfg.currency_locale || 'en-IN'
  const symbol = opts?.symbol || cfg.currency_symbol || '₹'

  try {
    const cacheKey = `${locale}|${currency}`
    let formatter = currencyFormatterCache.get(cacheKey)
    if (!formatter) {
      formatter = new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
      })
      currencyFormatterCache.set(cacheKey, formatter)
    }
    return formatter.format(safeVal)
  } catch {
    return `${symbol}${safeVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  }
}

export function formatNumber(amount: number | string | null | undefined): string {
  const numeric = Number(amount ?? 0)
  const safeVal = Number.isFinite(numeric) ? numeric : 0
  const cfg = useSiteSettingsStore.getState().settings
  const locale = cfg.currency_locale || 'en-IN'
  return safeVal.toLocaleString(locale)
}

export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '-'
  const cfg = useSiteSettingsStore.getState().settings
  const locale = cfg.currency_locale || 'en-IN'
  const timeZone = cfg.timezone || undefined

  try {
    const d = new Date(dateStr)
    if (Number.isNaN(d.getTime())) return dateStr
    return d.toLocaleDateString(locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
    })
  } catch {
    return dateStr
  }
}
