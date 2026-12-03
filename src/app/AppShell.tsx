import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'

import { LiveRegion } from '../components/LiveRegion'
import type { RepositoryResult } from '../db/repositories/post-repository'
import { BoardNavigator } from '../features/boards/BoardNavigator'
import { useBoards } from '../features/boards/use-boards'
import { DigestPanel } from '../features/digest/DigestPanel'
import {
  applySubmitResult,
  getComposerStatus,
  setComposerStatus,
  type ComposerStatusMap,
} from '../features/posts/composer-status'
import { applyCreateResult, getDraft, setDraft, type DraftMap } from '../features/posts/draft-store'
import { PostComposer } from '../features/posts/PostComposer'
import { PostFeed } from '../features/posts/PostFeed'
import { end, tryBegin, type SubmitGate } from '../features/posts/submit-gate'
import { useBoardPosts } from '../features/posts/use-board-posts'
import { StatusBar } from '../features/sync/StatusBar'
import { useConnectivity } from '../features/sync/use-connectivity'
import { useSync } from '../features/sync/use-sync'
import type { FieldErrors, ValidPostInput } from '../lib/post-validator'
import type { Post } from '../types/post'
import { useRepository } from './repository-context'

const BOARD_PANEL_ID = 'board-panel'

export function AppShell(): ReactElement {
  const repository = useRepository()
  const {
    boards,
    loadState: boardsLoadState,
    error: boardsError,
    retry: retryBoards,
  } = useBoards(repository)

  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<DraftMap>({})
  const [statuses, setStatuses] = useState<ComposerStatusMap>({})
  const gateRef = useRef<SubmitGate>({})
  const [postAnnouncement, setPostAnnouncement] = useState<{ id: string; text: string }>()
  const [navOpen, setNavOpen] = useState(false)
  const navToggleRef = useRef<HTMLButtonElement>(null)

  const activeBoard = boards.find((board) => board.id === selectedBoardId)
    ?? boards.find((board) => board.slug === 'announcements')
    ?? null
  const activeBoardId = activeBoard?.id ?? null
  const connectivity = useConnectivity()
  const localRepository = 'watchSyncCounts' in repository ? repository : null
  const sync = useSync(localRepository, connectivity)
  const { syncNow } = sync
  const {
    posts,
    loadState: postsLoadState,
    error: postsError,
    isRetrying,
    retry: retryPosts,
    addPost,
  } = useBoardPosts(repository, activeBoardId, sync.refreshToken)

  const liveMessage = postAnnouncement?.text ?? (
    postsLoadState === 'ready' && activeBoard
      ? posts.length === 0
        ? `No posts yet on ${activeBoard.name}.`
        : `Loaded ${posts.length} posts for ${activeBoard.name}.`
      : boardsLoadState === 'ready' && postsLoadState !== 'error'
        ? `Loaded ${boards.length} boards.`
        : ''
  )

  const closeNavigator = useCallback(() => {
    setNavOpen(false)
    navToggleRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!navOpen) {
      return
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeNavigator()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [navOpen, closeNavigator])

  const handleSelectBoard = useCallback(
    (boardId: string) => {
      setSelectedBoardId(boardId)
      if (boardId !== activeBoardId) {
        setPostAnnouncement(undefined)
      }
      if (navOpen) {
        closeNavigator()
      }
    },
    [activeBoardId, navOpen, closeNavigator],
  )

  const handleDraftChange = useCallback(
    (draft: { title: string; content: string }) => {
      if (activeBoardId === null) {
        return
      }
      setDrafts((current) => setDraft(current, activeBoardId, draft))
    },
    [activeBoardId],
  )

  const handleInvalid = useCallback(
    (errors: FieldErrors) => {
      if (activeBoardId === null) {
        return
      }
      setStatuses((current) =>
        setComposerStatus(current, activeBoardId, {
          ...getComposerStatus(current, activeBoardId),
          fieldErrors: errors,
        }),
      )
    },
    [activeBoardId],
  )

  const handleSubmit = useCallback(
    async (input: ValidPostInput) => {
      const boardId = activeBoardId
      if (boardId === null) {
        return
      }

      const begin = tryBegin(gateRef.current, boardId)
      if (!begin.began) {
        return
      }
      gateRef.current = begin.gate

      setStatuses((current) =>
        setComposerStatus(current, boardId, {
          ...getComposerStatus(current, boardId),
          submitting: true,
          fieldErrors: {},
        }),
      )

      const boardName = boards.find((board) => board.id === boardId)?.name ?? 'the board'

      let result: RepositoryResult<Post>
      try {
        result = await repository.createPost({
          boardId,
          title: input.title,
          content: input.content,
        })
      } catch {
        result = {
          ok: false,
          error: { kind: 'unavailable', message: 'The post could not be created.' },
        }
      }

      gateRef.current = end(gateRef.current, boardId)
      setStatuses((current) => applySubmitResult(current, boardId, result))
      setDrafts((current) => applyCreateResult(current, boardId, result))

      if (result.ok) {
        addPost(boardId, result.value)
        setPostAnnouncement({ id: result.value.mutationId, text: `Post added to ${boardName}.` })
        if (navigator.onLine) {
          syncNow()
        }
      }
    },
    [activeBoardId, addPost, boards, repository, syncNow],
  )

  return (
    <div className="app-shell">
      <div className="scanlines" aria-hidden="true" />

      <header className="site-header">
        <div>
          <h1 className="site-title">GhostBoard</h1>
          <p className="site-tagline">a resurrected bulletin board</p>
        </div>
        <p className="active-board">
          {activeBoard?.name ?? (boardsLoadState === 'error' ? 'Boards unavailable' : 'Loading boards…')}
        </p>
      </header>

      <div className="app-body">
        <nav className="site-nav" aria-label="Boards">
          <button
            ref={navToggleRef}
            type="button"
            className="nav-toggle"
            aria-expanded={navOpen}
            aria-controls={BOARD_PANEL_ID}
            onClick={() => setNavOpen((open) => !open)}
          >
            Boards
          </button>
          <div id={BOARD_PANEL_ID} className={`nav-panel${navOpen ? ' is-open' : ''}`}>
            <BoardNavigator
              boards={boards}
              activeBoardId={activeBoardId}
              loadState={boardsLoadState}
              error={boardsError}
              onSelectBoard={handleSelectBoard}
              onRetry={retryBoards}
            />
          </div>
        </nav>

        <main className="site-main">
          <section className="board-feed" aria-labelledby="board-heading">
            <header className="board-header">
              <h2 id="board-heading">{activeBoard?.name ?? 'Boards'}</h2>
              {activeBoard && <p>{activeBoard.description}</p>}
            </header>
            <PostFeed
              activeBoard={activeBoard}
              posts={posts}
              loadState={postsLoadState}
              error={postsError}
              isRetrying={isRetrying}
              syncingIds={sync.syncingIds}
              onRetry={sync.syncEnabled ? sync.retryOne : undefined}
              onRetryLoad={() => {
                setPostAnnouncement(undefined)
                retryPosts()
              }}
            />
          </section>

          {activeBoard === null ? null : (
            <PostComposer
              activeBoard={activeBoard}
              draft={getDraft(drafts, activeBoard.id)}
              onDraftChange={handleDraftChange}
              onInvalid={handleInvalid}
              onSubmit={handleSubmit}
              status={getComposerStatus(statuses, activeBoard.id)}
            />
          )}

          {localRepository && <DigestPanel repository={localRepository} />}
        </main>
      </div>

      <LiveRegion message={liveMessage} messageKey={postAnnouncement?.id} />
      <StatusBar
        connectivity={connectivity}
        storage={localRepository ? 'device' : 'memory'}
        syncEnabled={sync.syncEnabled}
        pendingCount={sync.pendingCount}
        failedCount={sync.failedCount}
        lastSyncedAt={sync.lastSyncedAt}
        syncError={sync.syncError}
        onRetry={sync.syncEnabled ? sync.retryAll : undefined}
      />
    </div>
  )
}
