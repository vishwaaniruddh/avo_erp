import { useCallback, useMemo, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { tablePreferenceApi } from '@/api/services'
import { useAuthStore } from '@/store/authStore'

export function useTablePreferences(tableKey: string) {
  const queryClient = useQueryClient()
  const { user, isAuthenticated } = useAuthStore()
  const userId = user?.id ?? null
  const queryKey = useMemo(() => ['user-table-preferences', userId] as const, [userId])
  const seqRef = useRef(0)

  const { data: preferencesMap = {} } = useQuery({
    queryKey,
    queryFn: tablePreferenceApi.getAll,
    enabled: isAuthenticated && !!userId,
    staleTime: 5 * 60 * 1000,
  })

  const saveMutation = useMutation({
    mutationFn: ({ key, hidden }: { key: string; hidden: string[]; seq: number }) =>
      tablePreferenceApi.save(key, hidden),
    onSuccess: (saved, vars) => {
      // Only sync back server response if no newer optimistic edit has happened
      if (vars.seq !== seqRef.current) {
        return
      }
      queryClient.setQueryData<Record<string, string[]>>(queryKey, (prev) => {
        const next = { ...(prev || {}) }
        if (!saved.hidden_columns || saved.hidden_columns.length === 0) {
          delete next[saved.table_key]
        } else {
          next[saved.table_key] = saved.hidden_columns
        }
        return next
      })
    },
  })

  const hiddenColumns = useMemo(() => {
    if (!tableKey) return []
    const cols = preferencesMap[tableKey]
    return Array.isArray(cols) ? cols : []
  }, [preferencesMap, tableKey])

  const setHiddenColumns = useCallback(
    (nextHidden: string[]) => {
      if (!tableKey || !isAuthenticated || !userId) return
      const clean = Array.from(new Set(nextHidden.map((s) => s.trim()).filter(Boolean)))
      const seq = ++seqRef.current

      // Optimistic cache update so checkbox toggles apply immediately
      queryClient.setQueryData<Record<string, string[]>>(queryKey, (prev) => {
        const next = { ...(prev || {}) }
        if (clean.length === 0) {
          delete next[tableKey]
        } else {
          next[tableKey] = clean
        }
        return next
      })

      saveMutation.mutate({ key: tableKey, hidden: clean, seq })
    },
    [tableKey, isAuthenticated, userId, queryClient, queryKey, saveMutation]
  )

  return {
    hiddenColumns,
    setHiddenColumns,
    isSaving: saveMutation.isPending,
  }
}
