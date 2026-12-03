import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import type { PostRepository, RepositoryError, RepositoryResult } from '../../db/repositories/post-repository'
import { startCancellableLoad } from '../../lib/cancellable-load'
import type { Post } from '../../types/post'
import { createLatestRequestGuard } from './latest-request-guard'

export type BoardPostsLoadState = 'loading' | 'error' | 'ready'

export interface UseBoardPostsResult {
  posts: Post[]
  loadState: BoardPostsLoadState
  error?: RepositoryError
  isRetrying: boolean
  retry: () => void
  addPost: (boardId: string, post: Post) => void
}

interface FeedTarget {
  repository: PostRepository
  boardId: string | null
  attempt: number
}

interface FeedResult {
  target: FeedTarget
  result: RepositoryResult<Post[]>
  storedPosts: Post[]
}

interface AddedPosts {
  target: FeedTarget
  posts: Post[]
}

const EMPTY_POSTS: Post[] = []

export function useBoardPosts(
  repository: PostRepository,
  boardId: string | null,
  refreshToken = 0,
): UseBoardPostsResult {
  const [attempt, setAttempt] = useState(0)
  const target = useMemo(() => ({ repository, boardId, attempt }), [repository, boardId, attempt])
  const [settled, setSettled] = useState<FeedResult>()
  const [added, setAdded] = useState<AddedPosts>()
  const [guard] = useState(createLatestRequestGuard)
  const currentTarget = useRef(target)

  useLayoutEffect(() => {
    currentTarget.current = target
  }, [target])

  useEffect(() => {
    const { repository, boardId } = target
    if (boardId === null) {
      return
    }

    const token = guard.issue()
    return startCancellableLoad(
      () => repository.listPostsByBoard(boardId),
      (outcome) => {
        if (guard.isCurrent(token)) {
          const result: RepositoryResult<Post[]> = outcome.ok ? outcome.value : {
            ok: false,
            error: { kind: 'unavailable', message: 'The posts could not be loaded.' },
          }
          setSettled((previous) => ({
            target,
            result,
            storedPosts: result.ok
              ? result.value
              : previous?.target === target ? previous.storedPosts : EMPTY_POSTS,
          }))
        }
      },
    )
  }, [guard, target, refreshToken])

  const retry = useCallback(() => {
    setAttempt((current) => current + 1)
  }, [])

  const addPost = useCallback((targetBoardId: string, post: Post) => {
    const activeTarget = currentTarget.current
    if (activeTarget.boardId !== targetBoardId) {
      return
    }
    setAdded((current) => ({
      target: activeTarget,
      posts: current?.target === activeTarget ? [...current.posts, post] : [post],
    }))
  }, [])

  // A refresh keeps the current view; a switch (including A → B → A) or
  // foreground retry gets a new target so that older results cannot take over.
  const view = settled?.target === target ? settled : undefined
  const result = view?.result
  const storedPosts = view?.storedPosts ?? EMPTY_POSTS
  const posts = useMemo(() => {
    if (added?.target !== target) {
      return storedPosts
    }
    if (storedPosts.length === 0) {
      return added.posts
    }
    const storedIds = new Set(storedPosts.map((post) => post.mutationId))
    const newPosts = added.posts.filter((post) => !storedIds.has(post.mutationId))
    return newPosts.length === 0 ? storedPosts : [...storedPosts, ...newPosts]
  }, [added, target, storedPosts])

  const loadState = result ? (result.ok ? 'ready' : 'error') : boardId === null ? 'ready' : 'loading'
  return {
    posts,
    loadState,
    error: result?.ok === false ? result.error : undefined,
    isRetrying:
      loadState === 'loading' &&
      settled?.result.ok === false &&
      settled.target.boardId === boardId,
    retry,
    addPost,
  }
}
