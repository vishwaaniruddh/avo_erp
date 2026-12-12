import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import {
  BarChart3,
  Crown,
  Activity,
  Sliders,
  Settings2,
  FileSpreadsheet,
} from 'lucide-react'
import { dashboardApi, ss8Api } from '@/api/services'
import { CockpitRenderer } from '@/components/ss8/CockpitRenderer'
import { MetricCataloguePanel } from '@/components/ss8/MetricCataloguePanel'
import { EnterpriseOverviewSection } from '@/components/dashboard/EnterpriseOverviewSection'
import { useSiteSettingsStore } from '@/store/siteSettingsStore'
import { Link, useSearchParams } from 'react-router-dom'

export function Dashboard() {
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const [manualRefreshing, setManualRefreshing] = useState(false)

  const activeTab = (searchParams.get('tab') || 'overview') as
    | 'overview'
    | 'owner'
    | 'coo'
    | 'catalogue'
    | 'config'

  const siteSettings = useSiteSettingsStore((s) => s.settings)
  const currencySymbol = siteSettings.currency_symbol || '₹'

  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ['dashboard-metrics'],
    queryFn: () => dashboardApi.getMetrics(false),
    enabled: activeTab === 'overview',
    refetchInterval: 30000,
    staleTime: 15000,
  })

  const { data: viewsMeta } = useQuery({
    queryKey: ['ss8-report-views'],
    queryFn: () => ss8Api.listReportViews(),
    enabled: activeTab === 'owner' || activeTab === 'coo',
    staleTime: 300000,
  })
  const stateOptions = viewsMeta?.filter_options?.states || []

  const handleForceRefresh = async () => {
    setManualRefreshing(true)
    try {
      const fresh = await dashboardApi.getMetrics(true)
      queryClient.setQueryData(['dashboard-metrics'], fresh)
    } finally {
      setManualRefreshing(false)
    }
  }

  const tabs = [
    { id: 'overview', label: 'Enterprise Overview', icon: BarChart3 },
    { id: 'owner', label: 'Owner Cockpit (OW-01..11)', icon: Crown },
    { id: 'coo', label: 'COO Field Cockpit (CO-01..06)', icon: Activity },
    { id: 'catalogue', label: 'Metric Catalogue (SS-28)', icon: Sliders },
    { id: 'config', label: 'Cockpit Config (SS-32)', icon: Settings2 },
  ] as const

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Executive Command Center</h1>
          <p className="text-sm text-slate-500">
            Unified commercial, collections, inventory, dispatch, sites &amp; governance telemetry
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/reports"
            className="inline-flex items-center justify-center h-9 px-3.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 shadow-2xs transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 mr-1.5 text-blue-600" />
            35 Reports Engine
          </Link>
          <Link
            to="/orders/new"
            className="inline-flex items-center justify-center h-9 px-4 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 shadow-sm transition-colors"
          >
            + Create New Sales Order
          </Link>
        </div>
      </div>

      {/* SS8 Command Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-2">
        {tabs.map((t) => {
          const Icon = t.icon
          const active = activeTab === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSearchParams(t.id === 'overview' ? {} : { tab: t.id })}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          )
        })}
      </div>

      {activeTab === 'owner' && (
        <CockpitRenderer
          roleType="owner"
          title="Owner Command Cockpit"
          subtitle="11 Real-Time Enterprise Oversight Panels — Non-Compliance, AR Aging, Money at Risk, Approvals, Scrap, Tenders & Solar EPC"
          branchOptions={stateOptions}
        />
      )}

      {activeTab === 'coo' && (
        <CockpitRenderer
          roleType="coo"
          title="COO Field Operations Cockpit"
          subtitle="6 Service Telemetry Panels — Live Field Work, Repeat-30d Hotspots, GPS Relocations, Assets Outside, Capacity & Engineer Rankings"
          branchOptions={stateOptions}
        />
      )}

      {activeTab === 'catalogue' && <MetricCataloguePanel mode="catalogue" />}
      {activeTab === 'config' && <MetricCataloguePanel mode="config" />}

      {activeTab === 'overview' && isLoading && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="h-36 rounded-xl bg-slate-100 animate-pulse border border-slate-200" />
          ))}
        </div>
      )}

      {activeTab === 'overview' && !isLoading && (error || !data) && (
        <div className="p-6 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-sm">
          Failed to fetch dashboard metrics. Please check server connectivity.
        </div>
      )}

      {activeTab === 'overview' && !isLoading && data && (
        <EnterpriseOverviewSection
          data={data}
          currencySymbol={currencySymbol}
          isFetching={isFetching || manualRefreshing}
          onRefresh={handleForceRefresh}
        />
      )}
    </div>
  )
}
