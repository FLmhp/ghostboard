import { useEffect, useState, type ReactElement, type ReactNode } from 'react'

import { createDexieRepository } from '../db/repositories/dexie-repository'
import { createMockRepository } from '../db/repositories/mock-repository'
import { seedBoards, seedPosts } from '../db/repositories/seed-data'
import { RepositoryContext } from './repository-context'
import { installTestHooks } from './test-hooks'

export interface AppProvidersProps {
  children: ReactNode
}

export function AppProviders({ children }: AppProvidersProps): ReactElement {
  // Keep one repository per committed provider. StrictMode may evaluate the
  // initializer twice, so creating a repository must not start any I/O.
  const [repository] = useState(() =>
    import.meta.env.VITE_GHOSTBOARD_REPOSITORY === 'mock'
      ? createMockRepository(seedBoards, seedPosts)
      : createDexieRepository(),
  )

  useEffect(() => {
    if ('failNextCall' in repository) {
      return installTestHooks({
        target: window,
        repository,
        isTestBuild: import.meta.env.VITE_GHOSTBOARD_TEST_HOOKS === 'true',
        search: window.location.search,
      })
    }
  }, [repository])

  return <RepositoryContext.Provider value={repository}>{children}</RepositoryContext.Provider>
}
