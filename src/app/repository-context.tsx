import { createContext, useContext } from 'react'

import type { DexieRepository } from '../db/repositories/dexie-repository'
import type { MockRepository } from '../db/repositories/mock-repository'

type AppRepository = DexieRepository | MockRepository

export const RepositoryContext = createContext<AppRepository | null>(null)

export function useRepository(): AppRepository {
  const repository = useContext(RepositoryContext)
  if (repository === null) {
    throw new Error('useRepository must be used inside AppProviders')
  }
  return repository
}
