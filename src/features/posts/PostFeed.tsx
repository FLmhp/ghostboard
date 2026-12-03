import type { ReactElement } from 'react'

import { StatusMessage } from '../../components/StatusMessage'
import type { RepositoryError } from '../../db/repositories/post-repository'
import type { Board } from '../../types/board'
import type { Post } from '../../types/post'
import { sortPosts } from './post-sort'
import { SyncBadge } from '../sync/SyncBadge'
import './post-feed.css'

export type PostFeedLoadState = 'loading' | 'error' | 'ready'

export interface PostFeedProps {
  activeBoard: Board | null
  posts: Post[]
  loadState: PostFeedLoadState
  error?: RepositoryError
  isRetrying?: boolean
  onRetryLoad: () => void
  syncingIds?: ReadonlySet<string>
  onRetry?: (mutationId: string) => void
}

const ORIGINS: Record<Post['origin'], string> = {
  'mock-seed': 'SAMPLE DATA',
  'local-demo': 'CREATED LOCALLY',
  remote: 'FROM SERVER',
}

export function PostFeed({
  activeBoard,
  posts,
  loadState,
  error,
  isRetrying = false,
  onRetryLoad,
  syncingIds,
  onRetry,
}: PostFeedProps): ReactElement {
  const status = loadState === 'loading'
    ? <StatusMessage variant="loading" text="Loading posts…" />
    : loadState === 'error'
      ? <StatusMessage
          variant="error"
          error={error ?? { kind: 'unavailable', message: 'The posts could not be loaded.' }}
        />
      : null
  // Keep Retry reachable while retrying, so a stalled load can be superseded.
  const retry = loadState === 'error' || isRetrying
    ? <button type="button" className="retry-button" onClick={onRetryLoad}>Retry</button>
    : null

  if (posts.length === 0 && status) {
    return <>{status}{retry}</>
  }

  if (activeBoard === null) {
    return (
      <p className="status-message status-message-empty">Select a board to read its posts.</p>
    )
  }

  if (posts.length === 0) {
    return (
      <StatusMessage
        variant="empty"
        text={`No posts yet on ${activeBoard.name}. Write the first one.`}
      />
    )
  }

  const feed = (
    <ul className="post-feed">
      {sortPosts(posts).map((post) => {
        const syncStatus = syncingIds?.has(post.mutationId) ? 'syncing' : post.syncStatus
        return (
          <li key={post.mutationId}>
            <article className="post-card">
              <header className="post-header">
                <h3 className="post-title">{post.title}</h3>
                <p className="post-meta">
                  <span className="post-author">{post.authorLabel}</span>
                  <time dateTime={post.clientCreatedAt}>
                    {post.clientCreatedAt.replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC')}
                  </time>
                </p>
                <p className="post-labels">
                  <span className="post-origin">{ORIGINS[post.origin]}</span>
                  {syncStatus === null ? (
                    <span className="post-local-demo">LOCAL DEMO</span>
                  ) : (
                    <SyncBadge status={syncStatus} />
                  )}
                </p>
              </header>
              <p className="post-content">{post.content}</p>
              {post.tags.length > 0 && (
                <ul className="post-tags">
                  {post.tags.map((tag, index) => (
                    <li key={`${tag}-${index}`}>#{tag}</li>
                  ))}
                </ul>
              )}
              {syncStatus === 'failed' && onRetry && (
                <button
                  type="button"
                  className="retry-button"
                  aria-label={`Retry syncing ${post.title}`}
                  onClick={() => onRetry(post.mutationId)}
                >
                  Retry
                </button>
              )}
            </article>
          </li>
        )
      })}
    </ul>
  )

  return status ? <>{status}{retry}{feed}</> : feed
}
