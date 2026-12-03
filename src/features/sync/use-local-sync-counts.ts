import { useEffect, useState } from 'react'

import type { DexieRepository } from '../../db/repositories/dexie-repository'
import type { SyncCounts } from '../../db/repositories/sync-store'

type CountSource = Pick<DexieRepository, 'watchSyncCounts'>

export function useLocalSyncCounts(source: CountSource | null): SyncCounts | null {
  const [counts, setCounts] = useState<SyncCounts | null>(null)

  useEffect(() => {
    if (source) {
      return source.watchSyncCounts(setCounts, () => setCounts(null))
    }
  }, [source])

  return source ? counts : null
}
