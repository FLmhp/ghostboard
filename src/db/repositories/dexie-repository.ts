import { liveQuery } from 'dexie'

import { validatePostInput } from '../../lib/post-validator'
import type { Board } from '../../types/board'
import type { Post } from '../../types/post'
import type { OutboxItem } from '../database'
import { GhostboardDatabase } from '../database'
import { initializeDatabase } from '../initialize-database'
import type {
  CreatePostInput,
  PostRepository,
  RepositoryError,
  RepositoryResult,
} from './post-repository'
import {
  SyncStoreFailure,
  type QueuedPost,
  type SyncCounts,
  type SyncStore,
} from './sync-store'

/** Fixed presentation order for the five seed boards; unknown slugs follow alphabetically. */
const BOARD_SLUG_ORDER: readonly string[] = [
  'announcements',
  'campus',
  'events',
  'general',
  'help',
]

export interface DexieRepository extends PostRepository, SyncStore {
  listRecentPosts(limit: number): Promise<RepositoryResult<Post[]>>
}

function boardRank(slug: string): number {
  const index = BOARD_SLUG_ORDER.indexOf(slug)
  return index === -1 ? BOARD_SLUG_ORDER.length : index
}

function sortBoards(boards: readonly Board[]): Board[] {
  return [...boards].sort((left, right) => {
    const rank = boardRank(left.slug) - boardRank(right.slug)
    if (rank !== 0) {
      return rank
    }
    return left.slug < right.slug ? -1 : left.slug > right.slug ? 1 : 0
  })
}

function unavailable(): RepositoryError {
  return { kind: 'unavailable', message: 'The local database is unavailable.' }
}

function notFoundBoard(boardId: string): RepositoryError {
  return { kind: 'not-found', message: `Board ${boardId} does not exist.` }
}

function canonicalPost(boardId: string, title: string, content: string): Post {
  return {
    mutationId: crypto.randomUUID(),
    boardId,
    authorLabel: 'GUEST',
    title,
    content,
    tags: [],
    clientCreatedAt: new Date().toISOString(),
    syncStatus: 'pending',
    origin: 'local-demo',
  }
}

function compareQueued(left: QueuedPost, right: QueuedPost): number {
  if (left.queuedAt !== right.queuedAt) {
    return left.queuedAt - right.queuedAt
  }
  return left.mutationId < right.mutationId ? -1 : left.mutationId > right.mutationId ? 1 : 0
}

/**
 * Creates the Dexie-backed repository. The instance is constructed eagerly but
 * never touches IndexedDB until the first operation: React lazy initializers
 * stay I/O-free and StrictMode double evaluation cannot race an open.
 *
 * Seeding is lazy and retryable: concurrent calls share one in-flight seed,
 * and a failed seed is forgotten so the next call retries the transaction.
 */
export function createDexieRepository(
  db: GhostboardDatabase = new GhostboardDatabase(),
): DexieRepository {
  let ready: Promise<void> | null = null

  function ensureReady(): Promise<void> {
    if (ready === null) {
      ready = initializeDatabase(db).catch((error: unknown) => {
        ready = null
        throw error
      })
    }
    return ready
  }

  function requireQueued(mutationId: string): Promise<OutboxItem> {
    return db.outbox.get(mutationId).then((queued) => {
      if (queued === undefined) {
        throw new SyncStoreFailure(
          'not-queued',
          `Mutation ${mutationId} is not queued for sync.`,
        )
      }
      return queued
    })
  }

  return {
    async listBoards(): Promise<RepositoryResult<Board[]>> {
      try {
        await ensureReady()
        return { ok: true, value: sortBoards(await db.boards.toArray()) }
      } catch {
        return { ok: false, error: unavailable() }
      }
    },

    async listPostsByBoard(boardId: string): Promise<RepositoryResult<Post[]>> {
      try {
        await ensureReady()
        const board = await db.boards.get(boardId)
        if (board === undefined) {
          return { ok: false, error: notFoundBoard(boardId) }
        }
        return { ok: true, value: await db.posts.where('boardId').equals(boardId).toArray() }
      } catch {
        return { ok: false, error: unavailable() }
      }
    },

    async createPost(input: CreatePostInput): Promise<RepositoryResult<Post>> {
      const validation = validatePostInput({ title: input.title, content: input.content })
      if (!validation.valid) {
        return {
          ok: false,
          error: {
            kind: 'validation',
            message: 'Post input is invalid.',
            fieldErrors: validation.errors,
          },
        }
      }

      try {
        await ensureReady()
        const board = await db.boards.get(input.boardId)
        if (board === undefined) {
          return { ok: false, error: notFoundBoard(input.boardId) }
        }

        const post = canonicalPost(
          input.boardId,
          validation.value.title,
          validation.value.content,
        )
        const queued: OutboxItem = {
          mutationId: post.mutationId,
          queuedAt: Date.now(),
          attempts: 0,
          nextAttemptAt: 0,
        }

        // One transaction: either both rows exist or neither does.
        await db.transaction('rw', db.posts, db.outbox, async () => {
          await db.posts.add(post)
          await db.outbox.add(queued)
        })

        return { ok: true, value: structuredClone(post) }
      } catch {
        return { ok: false, error: unavailable() }
      }
    },

    async listRecentPosts(limit: number): Promise<RepositoryResult<Post[]>> {
      if (!Number.isFinite(limit)) {
        return { ok: true, value: [] }
      }
      const count = Math.floor(limit)
      if (count <= 0) {
        return { ok: true, value: [] }
      }
      try {
        await ensureReady()
        return {
          ok: true,
          value: await db.posts.orderBy('clientCreatedAt').reverse().limit(count).toArray(),
        }
      } catch {
        return { ok: false, error: unavailable() }
      }
    },

    async listDueOutbox(now: number): Promise<QueuedPost[]> {
      await ensureReady()
      const rows = await db.outbox.where('nextAttemptAt').belowOrEqual(now).toArray()
      if (rows.length === 0) {
        return []
      }

      // bulkGet preserves the key order, so posts pair with rows by offset
      // without building a lookup map.
      const posts = await db.posts.bulkGet(rows.map((row) => row.mutationId))
      const due: QueuedPost[] = []
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index]!
        const post = posts[index]
        // Failed rows keep their outbox entry but must never become due again.
        if (post === undefined || post.syncStatus !== 'pending') {
          continue
        }
        due.push({ ...row, post })
      }
      return due.sort(compareQueued)
    },

    async getNextPendingAttemptAt(): Promise<number | null> {
      await ensureReady()
      const rows = await db.outbox.orderBy('nextAttemptAt').toArray()
      if (rows.length === 0) {
        return null
      }

      const posts = await db.posts.bulkGet(rows.map((row) => row.mutationId))
      for (let index = 0; index < rows.length; index += 1) {
        if (posts[index]?.syncStatus === 'pending') {
          return rows[index]!.nextAttemptAt
        }
      }
      return null
    },

    async listQueuedMutationIds(): Promise<string[]> {
      await ensureReady()
      return db.outbox.orderBy('queuedAt').primaryKeys()
    },

    async markSynced(mutationId: string, serverPost: Post): Promise<void> {
      if (serverPost.mutationId !== mutationId) {
        throw new SyncStoreFailure(
          'invalid-post',
          `Server post ${serverPost.mutationId} does not match mutation ${mutationId}.`,
        )
      }

      await db.transaction('rw', db.posts, db.outbox, async () => {
        await requireQueued(mutationId)
        const existing = await db.posts.get(mutationId)
        if (existing === undefined) {
          throw new SyncStoreFailure('unknown-post', `Post ${mutationId} does not exist.`)
        }

        await db.posts.put({
          mutationId,
          boardId: serverPost.boardId,
          authorLabel: serverPost.authorLabel,
          title: serverPost.title,
          content: serverPost.content,
          tags: [...serverPost.tags],
          clientCreatedAt: serverPost.clientCreatedAt,
          syncStatus: 'synced',
          origin: existing.origin,
        })
        await db.outbox.delete(mutationId)
      })
    },

    async markFailed(
      mutationId: string,
      error: string,
      attempts: number,
      nextAttemptAt: number,
      final: boolean,
    ): Promise<void> {
      await db.transaction('rw', db.posts, db.outbox, async () => {
        const queued = await requireQueued(mutationId)
        const existing = await db.posts.get(mutationId)
        if (existing === undefined) {
          throw new SyncStoreFailure('unknown-post', `Post ${mutationId} does not exist.`)
        }

        await db.outbox.put({
          mutationId,
          queuedAt: queued.queuedAt,
          attempts,
          nextAttemptAt,
          lastError: error,
        })
        await db.posts.put({
          ...existing,
          syncStatus: final ? 'failed' : 'pending',
          lastError: error,
        })
      })
    },

    async resetForRetry(mutationId: string): Promise<void> {
      await db.transaction('rw', db.posts, db.outbox, async () => {
        const queued = await requireQueued(mutationId)
        const existing = await db.posts.get(mutationId)
        if (existing === undefined) {
          throw new SyncStoreFailure('unknown-post', `Post ${mutationId} does not exist.`)
        }

        await db.outbox.put({
          mutationId,
          queuedAt: queued.queuedAt,
          attempts: 0,
          nextAttemptAt: 0,
        })
        await db.posts.put({
          mutationId,
          boardId: existing.boardId,
          authorLabel: existing.authorLabel,
          title: existing.title,
          content: existing.content,
          tags: existing.tags,
          clientCreatedAt: existing.clientCreatedAt,
          syncStatus: 'pending',
          origin: existing.origin,
        })
      })
    },

    async upsertRemotePosts(incoming: Post[]): Promise<void> {
      const byId = new Map<string, Post>()
      for (const post of incoming) {
        byId.set(post.mutationId, post)
      }
      if (byId.size === 0) {
        return
      }

      await db.transaction('rw', db.posts, async () => {
        for (const [mutationId, post] of byId) {
          const existing = await db.posts.get(mutationId)
          // Local work wins over a pulled copy until it is acknowledged.
          if (existing?.syncStatus === 'pending' || existing?.syncStatus === 'failed') {
            continue
          }
          await db.posts.put({
            mutationId,
            boardId: post.boardId,
            authorLabel: post.authorLabel,
            title: post.title,
            content: post.content,
            tags: [...post.tags],
            clientCreatedAt: post.clientCreatedAt,
            syncStatus: 'synced',
            origin: existing === undefined ? 'remote' : existing.origin,
          })
        }
      })
    },

    async countPending(): Promise<number> {
      await ensureReady()
      return db.posts.where('syncStatus').equals('pending').count()
    },

    async countFailed(): Promise<number> {
      await ensureReady()
      return db.posts.where('syncStatus').equals('failed').count()
    },

    watchSyncCounts(
      onCounts: (counts: SyncCounts) => void,
      onError: (error: unknown) => void,
    ): () => void {
      const subscription = liveQuery(async () => ({
        pendingCount: await db.posts.where('syncStatus').equals('pending').count(),
        failedCount: await db.posts.where('syncStatus').equals('failed').count(),
      })).subscribe({ next: onCounts, error: onError })

      void ensureReady().catch(onError)
      return () => subscription.unsubscribe()
    },
  }
}
