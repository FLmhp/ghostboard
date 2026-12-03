import type { Post } from '../../types/post'
import type { OutboxItem } from '../database'

export type SyncStoreFailureCode = 'not-queued' | 'unknown-post' | 'invalid-post'

/**
 * Sync_Store operations reject instead of returning a RepositoryResult: a
 * rejected mutation is a programming or storage fault, never a user-level
 * validation outcome.
 */
export class SyncStoreFailure extends Error {
  readonly code: SyncStoreFailureCode

  constructor(code: SyncStoreFailureCode, message: string) {
    super(message)
    this.name = 'SyncStoreFailure'
    this.code = code
  }
}

export interface QueuedPost extends OutboxItem {
  post: Post
}

export interface SyncCounts {
  pendingCount: number
  failedCount: number
}

export interface SyncStore {
  /**
   * Pending rows whose `nextAttemptAt` is due, oldest queue position first.
   * Failed posts keep an outbox row for manual retry but are never due.
   */
  listDueOutbox(now: number): Promise<QueuedPost[]>
  /**
   * Earliest `nextAttemptAt` among *pending* outbox rows, or null when nothing
   * pending remains. Failed rows are excluded so a terminal +24h marker cannot
   * wake an automatic timer.
   */
  getNextPendingAttemptAt(): Promise<number | null>
  /**
   * Every outstanding outbox id: pending (including those waiting out a
   * backoff) plus failed. Global manual retry resets exactly these rows.
   */
  listQueuedMutationIds(): Promise<string[]>
  markSynced(mutationId: string, serverPost: Post): Promise<void>
  markFailed(
    mutationId: string,
    error: string,
    attempts: number,
    nextAttemptAt: number,
    final: boolean,
  ): Promise<void>
  /**
   * Resets attempts, `nextAttemptAt` and any stored error, and marks the post
   * pending again. Rejects with `SyncStoreFailure('not-queued')` when the row
   * was already acknowledged (for example by another tab); callers treat that
   * as a benign already-settled race.
   */
  resetForRetry(mutationId: string): Promise<void>
  upsertRemotePosts(posts: Post[]): Promise<void>
  countPending(): Promise<number>
  countFailed(): Promise<number>
  /**
   * Observes live pending/failed counts through Dexie liveQuery, so other tabs
   * invalidate the counts without application-level polling. Returns an
   * unsubscribe function.
   */
  watchSyncCounts(
    onCounts: (counts: SyncCounts) => void,
    onError: (error: unknown) => void,
  ): () => void
}
