import { useCallback, useEffect, useState } from 'react'

import type { PostRepository, RepositoryError } from '../../db/repositories/post-repository'
import { startCancellableLoad } from '../../lib/cancellable-load'
import type { Board } from '../../types/board'

export type LoadState = 'loading' | 'error' | 'ready'

export interface UseBoardsResult {
  boards: Board[]
  loadState: LoadState
  error?: RepositoryError
  retry: () => void
}

export function useBoards(repository: PostRepository): UseBoardsResult {
  const [boards, setBoards] = useState<Board[]>([])
  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [error, setError] = useState<RepositoryError | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)

  useEffect(
    () =>
      startCancellableLoad(
        // Let the provider's mount effect install the test seam before the first read.
        () => Promise.resolve().then(() => repository.listBoards()),
        (outcome) => {
          if (!outcome.ok) {
            setLoadState('error')
            setError({ kind: 'unavailable', message: 'The boards could not be loaded.' })
            return
          }
          const result = outcome.value
          if (result.ok) {
            setBoards(result.value)
            setLoadState('ready')
            setError(undefined)
          } else {
            setLoadState('error')
            setError(result.error)
          }
        },
      ),
    [repository, attempt],
  )

  const retry = useCallback(() => {
    setLoadState('loading')
    setError(undefined)
    setAttempt((current) => current + 1)
  }, [])

  return { boards, loadState, error, retry }
}
