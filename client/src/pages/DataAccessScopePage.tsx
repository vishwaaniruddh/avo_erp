import { useId, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  Globe,
  Lock,
  MapPin,
  MapPinned,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react'
import { identityApi, mastersApi } from '@/api/services'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import type {
  CityMaster,
  StateMaster,
  User,
  UserScopeMode,
  UserScopeSummary,
  ZoneMaster,
} from '@/types'

const SCOPE_MODE_OPTIONS: {
  value: UserScopeMode
  title: string
  subtitle: string
  icon: typeof Globe
}[] = [
  {
    value: 'global',
    title: 'All India (Global)',
    subtitle: 'Access records in every Zone, State, and City.',
    icon: Globe,
  },
  {
    value: 'territory',
    title: 'Territory Only',
    subtitle: 'Restrict view and actions to selected Zones / States / Cities.',
    icon: MapPinned,
  },
  {
    value: 'own_only',
    title: 'Own Records Only',
    subtitle: 'View and update only Leads, Visits, and Quotes assigned to this user.',
    icon: Lock,
  },
  {
    value: 'own_and_territory',
    title: 'Own + Territory',
    subtitle: 'Access records assigned personally plus everything inside selected territory.',
    icon: UserCheck,
  },
]

interface DraftState {
  userId: number
  scopeMode: UserScopeMode
  zoneIds: number[]
  stateIds: number[]
  cityIds: number[]
}

function isSuperUser(user?: User | null): boolean {
  if (!user) return false
  return user.role === 'admin' || user.role_type === 'Admin' || (user.role_type === 'Executive' && user.level === 'L3')
}

function areArraysEqual(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false
  const sortedA = [...a].sort((x, y) => x - y)
  const sortedB = [...b].sort((x, y) => x - y)
  return sortedA.every((val, idx) => val === sortedB[idx])
}

export function DataAccessScopePage() {
  const queryClient = useQueryClient()
  const baseId = useId()

  const [userSearch, setUserSearch] = useState('')
  const [userFilter, setUserFilter] = useState<'ALL' | 'RESTRICTED' | 'GLOBAL'>('ALL')
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null)
  const [draft, setDraft] = useState<DraftState | null>(null)

  const [focusedZoneId, setFocusedZoneId] = useState<number | 'ALL'>('ALL')
  const [focusedStateId, setFocusedStateId] = useState<number | 'ALL'>('ALL')
  const [stateSearch, setStateSearch] = useState('')
  const [citySearch, setCitySearch] = useState('')

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const { data: users = [], isLoading: usersLoading } = useQuery({
    queryKey: ['identity-users'],
    queryFn: identityApi.getUsers,
  })

  const { data: summaries = {} } = useQuery<Record<number, UserScopeSummary>>({
    queryKey: ['identity-scope-summaries'],
    queryFn: identityApi.getScopeSummaries,
  })

  const effectiveSelectedUserId = useMemo(() => {
    if (selectedUserId !== null) return selectedUserId
    const firstRestricted = users.find((u) => !isSuperUser(u))
    return (firstRestricted || users[0])?.id ?? null
  }, [selectedUserId, users])

  const selectedUser = useMemo(
    () => users.find((u) => u.id === effectiveSelectedUserId) || null,
    [users, effectiveSelectedUserId]
  )

  const { data: userScopeConfig, isLoading: scopeLoading } = useQuery({
    queryKey: ['identity-user-scope', effectiveSelectedUserId],
    queryFn: () => identityApi.getUserScope(effectiveSelectedUserId!, 'ALL'),
    enabled: effectiveSelectedUserId !== null,
  })

  const activeDraft: DraftState = useMemo(() => {
    if (draft && draft.userId === effectiveSelectedUserId) {
      return draft
    }
    return {
      userId: effectiveSelectedUserId ?? 0,
      scopeMode: userScopeConfig?.scope_mode || 'global',
      zoneIds: userScopeConfig?.zone_ids || [],
      stateIds: userScopeConfig?.state_ids || [],
      cityIds: userScopeConfig?.city_ids || [],
    }
  }, [draft, effectiveSelectedUserId, userScopeConfig])

  const scopeMode = activeDraft.scopeMode
  const selectedZoneIds = activeDraft.zoneIds
  const selectedStateIds = activeDraft.stateIds
  const selectedCityIds = activeDraft.cityIds
  const needTerritoryLookups = Boolean(
    selectedUser && !isSuperUser(selectedUser) && (scopeMode === 'territory' || scopeMode === 'own_and_territory')
  )

  const { data: zones = [] } = useQuery<ZoneMaster[]>({
    queryKey: ['masters-zones'],
    queryFn: () => mastersApi.getZones(),
    enabled: needTerritoryLookups,
    staleTime: 300000,
  })

  const { data: states = [] } = useQuery<StateMaster[]>({
    queryKey: ['masters-states'],
    queryFn: () => mastersApi.getStates(),
    enabled: needTerritoryLookups,
    staleTime: 300000,
  })

  const { data: cities = [] } = useQuery<CityMaster[]>({
    queryKey: ['masters-cities'],
    queryFn: () => mastersApi.getCities(),
    enabled: needTerritoryLookups,
    staleTime: 300000,
  })

  const updateDraft = (updater: (prev: DraftState) => DraftState) => {
    setDraft(updater(activeDraft))
  }

  const updateMutation = useMutation({
    mutationFn: (payload: {
      userId: number
      scope_mode: UserScopeMode
      zone_ids: number[]
      state_ids: number[]
      city_ids: number[]
    }) =>
      identityApi.updateUserScope(payload.userId, {
        module_key: 'ALL',
        scope_mode: payload.scope_mode,
        zone_ids: payload.zone_ids,
        state_ids: payload.state_ids,
        city_ids: payload.city_ids,
      }),
    onSuccess: (updated) => {
      setDraft(null)
      queryClient.invalidateQueries({ queryKey: ['identity-scope-summaries'] })
      queryClient.invalidateQueries({ queryKey: ['identity-user-scope', updated.user_id] })
      queryClient.invalidateQueries({ queryKey: ['identity-users'] })
      queryClient.invalidateQueries({ queryKey: ['identity-my-scope'] })
      setFeedback({ type: 'success', message: `Saved data scope rules for ${selectedUser?.name || 'user'}.` })
      setTimeout(() => setFeedback(null), 4000)
    },
    onError: (err: any) => {
      setFeedback({ type: 'error', message: err?.message || 'Failed to save data scope configuration.' })
    },
  })

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase()
    return users.filter((u) => {
      const summary = summaries[u.id]
      const mode = summary?.scope_mode || (isSuperUser(u) ? 'global' : 'own_only')
      if (userFilter === 'RESTRICTED' && mode === 'global') return false
      if (userFilter === 'GLOBAL' && mode !== 'global') return false
      if (!q) return true
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.role_type || '').toLowerCase().includes(q) ||
        (u.designation || '').toLowerCase().includes(q)
      )
    })
  }, [users, summaries, userSearch, userFilter])

  const selectedUserIsSuper = isSuperUser(selectedUser)
  const isTerritoryMode = scopeMode === 'territory' || scopeMode === 'own_and_territory'

  const isDirty = useMemo(() => {
    if (!userScopeConfig) return false
    if (scopeMode !== userScopeConfig.scope_mode) return true
    if (!isTerritoryMode) return false
    return (
      !areArraysEqual(selectedZoneIds, userScopeConfig.zone_ids || []) ||
      !areArraysEqual(selectedStateIds, userScopeConfig.state_ids || []) ||
      !areArraysEqual(selectedCityIds, userScopeConfig.city_ids || [])
    )
  }, [userScopeConfig, scopeMode, isTerritoryMode, selectedZoneIds, selectedStateIds, selectedCityIds])

  const effectiveCascade = useMemo(() => {
    if (selectedUserIsSuper || scopeMode === 'global') {
      return {
        zoneIds: new Set<number>(zones.map((z) => z.id)),
        stateIds: new Set<number>(states.map((s) => s.id)),
        cityIds: new Set<number>(cities.map((c) => c.id)),
      }
    }
    if (scopeMode === 'own_only') {
      return {
        zoneIds: new Set<number>(),
        stateIds: new Set<number>(),
        cityIds: new Set<number>(),
      }
    }
    const zoneSet = new Set<number>(selectedZoneIds)
    const stateSet = new Set<number>(selectedStateIds)
    for (const s of states) {
      if (s.zone_id && zoneSet.has(Number(s.zone_id))) {
        stateSet.add(Number(s.id))
      }
    }
    const citySet = new Set<number>(selectedCityIds)
    for (const c of cities) {
      if (c.state_id && stateSet.has(Number(c.state_id))) {
        citySet.add(Number(c.id))
      }
    }
    return { zoneIds: zoneSet, stateIds: stateSet, cityIds: citySet }
  }, [selectedUserIsSuper, scopeMode, zones, states, cities, selectedZoneIds, selectedStateIds, selectedCityIds])

  const visibleStates = useMemo(() => {
    const q = stateSearch.trim().toLowerCase()
    return states.filter((s) => {
      if (focusedZoneId !== 'ALL' && Number(s.zone_id) !== focusedZoneId) return false
      if (!q) return true
      return s.name.toLowerCase().includes(q) || (s.code || '').toLowerCase().includes(q)
    })
  }, [states, focusedZoneId, stateSearch])

  const visibleCities = useMemo(() => {
    const q = citySearch.trim().toLowerCase()
    const list = cities.filter((c) => {
      if (q) {
        return (
          c.name.toLowerCase().includes(q) ||
          (c.state_name || '').toLowerCase().includes(q) ||
          (c.pincode || '').toLowerCase().includes(q)
        )
      }
      if (focusedStateId !== 'ALL') {
        return Number(c.state_id) === focusedStateId
      }
      if (focusedZoneId !== 'ALL') {
        return Number(c.zone_id) === focusedZoneId
      }
      return effectiveCascade.cityIds.has(c.id) || selectedCityIds.includes(c.id)
    })
    return list.slice(0, 200)
  }, [cities, citySearch, focusedStateId, focusedZoneId, effectiveCascade.cityIds, selectedCityIds])

  const stateCountsByZone = useMemo(() => {
    const map: Record<number, number> = {}
    for (const s of states) {
      if (s.zone_id) map[Number(s.zone_id)] = (map[Number(s.zone_id)] || 0) + 1
    }
    return map
  }, [states])

  const toggleIdInDraft = (field: 'zoneIds' | 'stateIds' | 'cityIds', id: number) => {
    updateDraft((prev) => {
      const list = prev[field]
      return {
        ...prev,
        [field]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id],
      }
    })
  }

  const handleSelectUser = (userId: number) => {
    setSelectedUserId(userId)
    setDraft(null)
    setFocusedZoneId('ALL')
    setFocusedStateId('ALL')
    setStateSearch('')
    setCitySearch('')
    setFeedback(null)
  }

  const handleResetDraft = () => {
    setDraft(null)
    setFeedback(null)
  }

  const handleClearTerritory = () => {
    updateDraft((prev) => ({ ...prev, zoneIds: [], stateIds: [], cityIds: [] }))
  }

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedUser || selectedUserIsSuper) return
    if (isTerritoryMode && selectedZoneIds.length === 0 && selectedStateIds.length === 0 && selectedCityIds.length === 0) {
      setFeedback({
        type: 'error',
        message: 'Select at least one Zone, State, or City before saving a Territory scope.',
      })
      return
    }
    setFeedback(null)
    updateMutation.mutate({
      userId: selectedUser.id,
      scope_mode: scopeMode,
      zone_ids: isTerritoryMode ? selectedZoneIds : [],
      state_ids: isTerritoryMode ? selectedStateIds : [],
      city_ids: isTerritoryMode ? selectedCityIds : [],
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-zinc-900 tracking-tight flex items-center gap-2">
            <MapPinned className="w-4 h-4 text-zinc-800" />
            Data Access &amp; Scope
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Grant micro-level Zone, State, and City visibility per user. Enforced across Sales Leads, Visits, Quotes, and Customers.
          </p>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-zinc-500">
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-100 border border-zinc-200 font-medium text-zinc-700">
            <Users className="w-3 h-3" /> {users.length} Users
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-100 border border-zinc-200 font-medium text-zinc-700">
            <Compass className="w-3 h-3" /> {zones.length} Zones · {states.length} States · {cities.length} Cities
          </span>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
          className={`flex items-center gap-2 px-3 py-2 rounded-md border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <Card className="lg:col-span-4 border-zinc-200 shadow-none">
          <CardContent className="p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-zinc-900">Select User</h2>
              <div className="inline-flex rounded-md border border-zinc-200 bg-zinc-50 p-0.5 text-[10px]">
                {(['ALL', 'RESTRICTED', 'GLOBAL'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setUserFilter(tab)}
                    className={`px-2 py-0.5 rounded font-medium cursor-pointer transition-colors ${
                      userFilter === tab
                        ? 'bg-zinc-900 text-white'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {tab === 'ALL' ? 'All' : tab === 'RESTRICTED' ? 'Scoped' : 'Global'}
                  </button>
                ))}
              </div>
            </div>

            <search>
              <label htmlFor={`${baseId}-user-search`} className="sr-only">
                Search users by name, email, or role
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id={`${baseId}-user-search`}
                  type="search"
                  placeholder="Search user name, email, role..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  autoCapitalize="none"
                  spellCheck={false}
                  className="w-full h-8 pl-8 pr-2.5 text-xs rounded-md border border-zinc-200 bg-zinc-50/70 focus:bg-white focus:outline-none focus:ring-1 focus:ring-zinc-900"
                />
              </div>
            </search>

            <div className="max-h-[540px] overflow-y-auto divide-y divide-zinc-100 border border-zinc-200 rounded-md bg-white">
              {usersLoading ? (
                <div className="p-4 text-xs text-zinc-500 text-center">Loading users...</div>
              ) : filteredUsers.length === 0 ? (
                <div className="p-4 text-xs text-zinc-500 text-center">No matching users found.</div>
              ) : (
                filteredUsers.map((u) => {
                  const isSelected = u.id === effectiveSelectedUserId
                  const summary = summaries[u.id]
                  const mode = summary?.scope_mode || (isSuperUser(u) ? 'global' : 'own_only')
                  const badgeTone =
                    mode === 'global'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : mode === 'own_only'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-blue-50 text-blue-800 border-blue-200'

                  return (
                    <button
                      key={u.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleSelectUser(u.id)}
                      className={`w-full text-left px-3 py-2.5 transition-colors cursor-pointer block ${
                        isSelected
                          ? 'bg-zinc-900 text-white'
                          : 'hover:bg-zinc-50 text-zinc-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className={`text-xs font-semibold truncate ${isSelected ? 'text-white' : 'text-zinc-900'}`}>
                            {u.name}
                          </div>
                          <div className={`text-[10px] truncate mt-0.5 ${isSelected ? 'text-zinc-300' : 'text-zinc-500'}`}>
                            {u.role_type} · {u.level} · {u.designation || u.email}
                          </div>
                        </div>
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border shrink-0 ${
                            isSelected
                              ? 'bg-white/15 text-white border-white/25'
                              : badgeTone
                          }`}
                        >
                          {summary?.summary_label || (mode === 'global' ? 'Global' : 'Own Only')}
                        </span>
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-8 border-zinc-200 shadow-none">
          <CardContent className="p-4">
            {!selectedUser ? (
              <div className="py-12 text-center text-xs text-zinc-500">
                Select a user on the left to configure their geographic data access scope.
              </div>
            ) : scopeLoading ? (
              <div className="py-12 text-center text-xs text-zinc-500">
                Loading territory scope rules for {selectedUser.name}...
              </div>
            ) : (
              <form onSubmit={handleSave} className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-zinc-100">
                  <div>
                    <h2 className="text-sm font-bold text-zinc-900 flex items-center gap-2">
                      {selectedUser.name}
                      <span className="text-[10px] font-mono font-normal px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200">
                        {selectedUser.role_type} · {selectedUser.level}
                      </span>
                    </h2>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      {selectedUser.email} {selectedUser.department ? `· ${selectedUser.department}` : ''}
                    </p>
                  </div>

                  {!selectedUserIsSuper && (
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!isDirty || updateMutation.isPending}
                        onClick={handleResetDraft}
                        className="h-8 text-xs border-zinc-300"
                      >
                        <RotateCcw className="w-3.5 h-3.5 mr-1" />
                        Reset
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={!isDirty || updateMutation.isPending}
                        className="h-8 text-xs bg-zinc-900 hover:bg-zinc-800 text-white"
                      >
                        <Save className="w-3.5 h-3.5 mr-1" />
                        {updateMutation.isPending ? 'Saving...' : 'Save Scope Rules'}
                      </Button>
                    </div>
                  )}
                </div>

                {selectedUserIsSuper && (
                  <div className="flex items-start gap-2.5 p-3 rounded-md bg-emerald-50/70 border border-emerald-200 text-emerald-900 text-xs">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">Unrestricted Superuser Override</div>
                      <p className="text-[11px] text-emerald-800 mt-0.5">
                        Users with the <strong>Admin</strong> role or <strong>Executive (Level 3)</strong> archetype bypass geographic row filters and have global visibility across all Zones, States, and Cities.
                      </p>
                    </div>
                  </div>
                )}

                <fieldset disabled={selectedUserIsSuper} className="space-y-2">
                  <legend className="text-xs font-semibold text-zinc-800">
                    1. Choose Record Visibility Policy
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {SCOPE_MODE_OPTIONS.map((opt) => {
                      const Icon = opt.icon
                      const checked = (selectedUserIsSuper ? 'global' : scopeMode) === opt.value
                      const radioId = `${baseId}-mode-${opt.value}`
                      return (
                        <label
                          key={opt.value}
                          htmlFor={radioId}
                          className={`flex items-start gap-2.5 p-2.5 rounded-md border transition-colors ${
                            selectedUserIsSuper ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'
                          } ${
                            checked
                              ? 'border-zinc-900 bg-zinc-50 ring-1 ring-zinc-900'
                              : 'border-zinc-200 bg-white hover:bg-zinc-50/60'
                          }`}
                        >
                          <input
                            id={radioId}
                            type="radio"
                            name={`${baseId}-scope-mode`}
                            value={opt.value}
                            checked={checked}
                            onChange={() => updateDraft((prev) => ({ ...prev, scopeMode: opt.value }))}
                            className="mt-0.5 accent-zinc-900"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                              <Icon className="w-3.5 h-3.5 text-zinc-700" />
                              {opt.title}
                            </div>
                            <p className="text-[11px] text-zinc-500 mt-0.5 leading-snug">{opt.subtitle}</p>
                          </div>
                        </label>
                      )
                    })}
                  </div>
                </fieldset>

                {scopeMode === 'own_only' && !selectedUserIsSuper && (
                  <div className="flex items-start gap-2 p-3 rounded-md bg-amber-50/80 border border-amber-200 text-amber-900 text-xs">
                    <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <p className="text-[11px]">
                      <strong>Own Records Mode:</strong> Sales Leads, Visits, and Quotations are filtered to rows directly assigned to{' '}
                      <strong>{selectedUser.name}</strong>. Switch to <em>Territory Only</em> or <em>Own + Territory</em> above to grant Zone, State, or City access.
                    </p>
                  </div>
                )}

                {isTerritoryMode && !selectedUserIsSuper && (
                  <div className="space-y-3 pt-1">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-semibold text-zinc-800">
                          2. Select Allowed Zones, States, or Cities
                        </h3>
                        <p className="text-[11px] text-zinc-500">
                          Selecting a Zone grants all States &amp; Cities inside it. Leave Zones/States unchecked to grant specific Cities only.
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleClearTerritory}
                        disabled={selectedZoneIds.length === 0 && selectedStateIds.length === 0 && selectedCityIds.length === 0}
                        className="h-7 px-2.5 text-[11px] border-zinc-300 shrink-0"
                      >
                        Clear All Selections
                      </Button>
                    </div>

                    <div className="p-2.5 rounded-md bg-zinc-50 border border-zinc-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5 text-zinc-700">
                        <span className="font-semibold text-zinc-900">Effective Reach:</span>
                        <span className="px-1.5 py-0.5 rounded bg-white border border-zinc-200 font-mono text-[11px]">
                          {effectiveCascade.zoneIds.size} Zone(s)
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-white border border-zinc-200 font-mono text-[11px]">
                          {effectiveCascade.stateIds.size} State(s)
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-white border border-zinc-200 font-mono text-[11px]">
                          {effectiveCascade.cityIds.size} Cit{effectiveCascade.cityIds.size === 1 ? 'y' : 'ies'}
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        Direct rules: {selectedZoneIds.length}Z · {selectedStateIds.length}S · {selectedCityIds.length}C
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="border border-zinc-200 rounded-md bg-white flex flex-col">
                        <div className="px-2.5 py-2 border-b border-zinc-100 bg-zinc-50/70 flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-zinc-800">
                            Zones ({zones.length})
                          </span>
                          {focusedZoneId !== 'ALL' && (
                            <button
                              type="button"
                              onClick={() => {
                                setFocusedZoneId('ALL')
                                setFocusedStateId('ALL')
                              }}
                              className="text-[10px] text-blue-700 hover:underline cursor-pointer"
                            >
                              Show all
                            </button>
                          )}
                        </div>
                        <div className="p-1.5 space-y-0.5 max-h-72 overflow-y-auto">
                          {zones.map((z) => {
                            const checked = selectedZoneIds.includes(z.id)
                            const cid = `${baseId}-zone-${z.id}`
                            const focused = focusedZoneId === z.id
                            return (
                              <div
                                key={z.id}
                                className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded text-xs ${
                                  focused ? 'bg-zinc-100' : 'hover:bg-zinc-50'
                                }`}
                              >
                                <label htmlFor={cid} className="flex items-center gap-2 min-w-0 cursor-pointer flex-1">
                                  <input
                                    id={cid}
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleIdInDraft('zoneIds', z.id)}
                                    className="accent-zinc-900 rounded"
                                  />
                                  <span className="truncate font-medium text-zinc-800">{z.name}</span>
                                </label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFocusedZoneId(focused ? 'ALL' : z.id)
                                    setFocusedStateId('ALL')
                                  }}
                                  className="text-[10px] text-zinc-500 hover:text-zinc-900 px-1.5 py-0.5 rounded hover:bg-zinc-200/70 cursor-pointer shrink-0"
                                >
                                  {stateCountsByZone[z.id] || 0} states →
                                </button>
                              </div>
                            )
                          })}
                        </div>
                      </div>

                      <div className="border border-zinc-200 rounded-md bg-white flex flex-col">
                        <div className="px-2.5 py-2 border-b border-zinc-100 bg-zinc-50/70 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-zinc-800">
                              States ({visibleStates.length})
                            </span>
                            {focusedStateId !== 'ALL' && (
                              <button
                                type="button"
                                onClick={() => setFocusedStateId('ALL')}
                                className="text-[10px] text-blue-700 hover:underline cursor-pointer"
                              >
                                Clear filter
                              </button>
                            )}
                          </div>
                          <label htmlFor={`${baseId}-state-search`} className="sr-only">
                            Search states
                          </label>
                          <input
                            id={`${baseId}-state-search`}
                            type="search"
                            placeholder="Filter states..."
                            value={stateSearch}
                            onChange={(e) => setStateSearch(e.target.value)}
                            className="w-full h-7 px-2 text-[11px] rounded border border-zinc-200 bg-white focus:outline-none focus:ring-1 focus:ring-zinc-900"
                          />
                        </div>
                        <div className="p-1.5 space-y-0.5 max-h-60 overflow-y-auto">
                          {visibleStates.map((s) => {
                            const direct = selectedStateIds.includes(s.id)
                            const viaZone = !direct && Boolean(s.zone_id && selectedZoneIds.includes(Number(s.zone_id)))
                            const sid = `${baseId}-state-${s.id}`
                            const focused = focusedStateId === s.id
                            return (
                              <div
                                key={s.id}
                                className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded text-xs ${
                                  focused ? 'bg-zinc-100' : 'hover:bg-zinc-50'
                                }`}
                              >
                                <label htmlFor={sid} className="flex items-center gap-2 min-w-0 cursor-pointer flex-1">
                                  <input
                                    id={sid}
                                    type="checkbox"
                                    checked={direct || viaZone}
                                    disabled={viaZone}
                                    onChange={() => toggleIdInDraft('stateIds', s.id)}
                                    className="accent-zinc-900 rounded"
                                  />
                                  <span className="truncate text-zinc-800">{s.name}</span>
                                  {viaZone && (
                                    <span className="text-[9px] px-1 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                                      via Zone
                                    </span>
                                  )}
                                </label>
                                <button
                                  type="button"
                                  onClick={() => setFocusedStateId(focused ? 'ALL' : s.id)}
                                  className="text-[10px] text-zinc-500 hover:text-zinc-900 px-1 py-0.5 rounded hover:bg-zinc-200/70 cursor-pointer shrink-0"
                                >
                                  Cities →
                                </button>
                              </div>
                            )
                          })}
                        </div>
                      </div>

                      <div className="border border-zinc-200 rounded-md bg-white flex flex-col">
                        <div className="px-2.5 py-2 border-b border-zinc-100 bg-zinc-50/70 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-zinc-800 flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-zinc-600" />
                              Cities ({cities.length})
                            </span>
                            <span className="text-[10px] text-zinc-500">
                              {citySearch.trim()
                                ? 'Search results'
                                : focusedStateId !== 'ALL'
                                ? 'In state'
                                : focusedZoneId !== 'ALL'
                                ? 'In zone'
                                : 'Selected'}
                            </span>
                          </div>
                          <label htmlFor={`${baseId}-city-search`} className="sr-only">
                            Search any city across India
                          </label>
                          <input
                            id={`${baseId}-city-search`}
                            type="search"
                            placeholder="Search city or PIN across India..."
                            value={citySearch}
                            onChange={(e) => setCitySearch(e.target.value)}
                            className="w-full h-7 px-2 text-[11px] rounded border border-zinc-200 bg-white focus:outline-none focus:ring-1 focus:ring-zinc-900"
                          />
                        </div>
                        <div className="p-1.5 space-y-0.5 max-h-60 overflow-y-auto">
                          {visibleCities.length === 0 ? (
                            <div className="p-3 text-[11px] text-zinc-500 text-center">
                              Click a Zone/State ("Cities →") or type a city name above to pick individual cities.
                            </div>
                          ) : (
                            visibleCities.map((c) => {
                              const direct = selectedCityIds.includes(c.id)
                              const viaParent = !direct && effectiveCascade.stateIds.has(Number(c.state_id))
                              const ctid = `${baseId}-city-${c.id}`
                              return (
                                <label
                                  key={c.id}
                                  htmlFor={ctid}
                                  className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded text-xs hover:bg-zinc-50 cursor-pointer"
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <input
                                      id={ctid}
                                      type="checkbox"
                                      checked={direct || viaParent}
                                      disabled={viaParent}
                                      onChange={() => toggleIdInDraft('cityIds', c.id)}
                                      className="accent-zinc-900 rounded"
                                    />
                                    <span className="truncate text-zinc-800">{c.name}</span>
                                  </span>
                                  <span className="text-[10px] text-zinc-400 truncate max-w-[95px]">
                                    {viaParent ? 'via State' : c.state_name || ''}
                                  </span>
                                </label>
                              )
                            })
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
