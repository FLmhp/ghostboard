import { useCallback, useEffect, useMemo, useState } from 'react'

import type { DexieRepository } from '../../db/repositories/dexie-repository'
import { isSupabaseConfigured } from '../../lib/supabase-client'
import { createSupabaseSyncTransport } from '../../services/supabase-sync-transport'
import { createSyncEngine, type SyncEvent } from '../../services/sync-engine'
import type { ConnectivityState } from '../../types/connectivity'
import { useLocalSyncCounts } from './use-local-sync-counts'

interface SyncView {
  syncingIds: ReadonlySet<string>
  syncError: string | null
  lastSyncedAt: string | undefined
  nextAttemptAt: number | null
  refreshToken: number
}

const NO_ACTIVE_PUSHES: ReadonlySet<string> = new Set()
const INITIAL_VIEW: SyncView = {
  syncingIds: NO_ACTIVE_PUSHES,
  syncError: null,
  lastSyncedAt: undefined,
  nextAttemptAt: null,
  refreshToken: 0,
}

export function useSync(store: DexieRepository | null, connectivity: ConnectivityState) {
  const counts = useLocalSyncCounts(store)
  const [view, setView] = useState(INITIAL_VIEW)
  const onEvent = useCallback((event: SyncEvent) => {
    if (event.type === 'syncing') {
      setView((current) => ({
        ...current,
        syncingIds: new Set(current.syncingIds).add(event.mutationId),
      }))
    } else {
      setView((current) => ({
        syncingIds: NO_ACTIVE_PUSHES,
        syncError: event.report.error,
        lastSyncedAt: event.report.lastSyncedAt ?? current.lastSyncedAt,
        nextAttemptAt: event.report.nextAttemptAt,
        refreshToken: current.refreshToken + 1,
      }))
    }
  }, [])

  const engine = useMemo(() => store && isSupabaseConfigured()
    ? createSyncEngine({ store, transport: createSupabaseSyncTransport(), onEvent })
    : null, [store, onEvent])

  const syncNow = useCallback(() => { if (engine) void engine.sync() }, [engine])
  const retryOne = useCallback((mutationId: string) => {
    if (engine) void engine.retry(mutationId)
  }, [engine])
  const retryAll = useCallback(() => { if (engine) void engine.retryAll() }, [engine])

  useEffect(() => {
    if (!engine) {
      return
    }
    const syncIfOnline = () => { if (navigator.onLine) syncNow() }
    const onVisibilityChange = () => { if (document.visibilityState === 'visible') syncIfOnline() }

    syncIfOnline()
    window.addEventListener('online', syncNow)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('online', syncNow)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [engine, syncNow])

  const { nextAttemptAt, refreshToken } = view
  useEffect(() => {
    if (!engine || connectivity === 'offline' || nextAttemptAt === null) {
      return
    }
    const timer = window.setTimeout(() => {
      if (navigator.onLine) syncNow()
    }, Math.max(0, nextAttemptAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [engine, connectivity, nextAttemptAt, refreshToken, syncNow])

  return {
    syncEnabled: engine !== null,
    syncingIds: view.syncingIds,
    pendingCount: counts?.pendingCount,
    failedCount: counts?.failedCount,
    lastSyncedAt: view.lastSyncedAt,
    syncError: view.syncError,
    refreshToken,
    syncNow,
    retryOne,
    retryAll,
  }
}
