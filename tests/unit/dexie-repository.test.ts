import 'fake-indexeddb/auto'

import { afterEach, describe, expect, it } from 'vitest'

import { GhostboardDatabase } from '../../src/db/database'
import { SEED_VERSION } from '../../src/db/initialize-database'
import {
  createDexieRepository,
  type DexieRepository,
} from '../../src/db/repositories/dexie-repository'
import { seedBoards, seedPosts } from '../../src/db/repositories/seed-data'
import { SyncStoreFailure, type SyncCounts } from '../../src/db/repositories/sync-store'
import type { Post } from '../../src/types/post'

const CANONICAL_SLUGS = ['announcements', 'campus', 'events', 'general', 'help']
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const databases = new Set<GhostboardDatabase>()

function uniqueName(): string {
  return `ghostboard-test-${crypto.randomUUID()}`
}

function openDatabase(name = uniqueName()): GhostboardDatabase {
  const db = new GhostboardDatabase(name)
  databases.add(db)
  return db
}

const VALID_INPUT = {
  boardId: seedBoards[0]!.id,
  title: '  A brand new thread  ',
  content: '  Written while the network was gone.  ',
}

afterEach(async () => {
  await Promise.all(
    [...databases].map(async (db) => {
      db.close()
      await db.delete()
    }),
  )
  databases.clear()
})

describe('DexieRepository persistence', () => {
  it('seeds five boards and the seed posts exactly once across reopens', async () => {
    const name = uniqueName()
    const db = openDatabase(name)
    const repository = createDexieRepository(db)

    const boards = await repository.listBoards()
    expect(boards.ok).toBe(true)
    if (!boards.ok) {
      return
    }
    expect(boards.value.map((board) => board.slug)).toEqual(CANONICAL_SLUGS)
    expect(await db.meta.get('seedVersion')).toEqual({
      key: 'seedVersion',
      value: SEED_VERSION,
    })
    expect(await db.outbox.count()).toBe(0)
    const seeded = await repository.listRecentPosts(100)
    expect(seeded.ok).toBe(true)
    if (!seeded.ok) {
      return
    }
    expect(seeded.value).toHaveLength(seedPosts.length)
    expect(seeded.value.every((post) => post.syncStatus === null)).toBe(true)

    db.close()
    const reopened = openDatabase(name)
    const reopenedRepository = createDexieRepository(reopened)
    const reopenedPosts = await reopenedRepository.listRecentPosts(100)
    expect(reopenedPosts.ok).toBe(true)
    if (reopenedPosts.ok) {
      expect(reopenedPosts.value).toHaveLength(seedPosts.length)
    }
    expect(await reopened.boards.count()).toBe(seedBoards.length)
  })

  it('retries a failed seed transaction without leaving partial rows', async () => {
    const db = openDatabase()
    const injected = () => {
      throw new Error('injected seed transaction failure')
    }
    db.meta.hook('creating', injected)
    const repository = createDexieRepository(db)

    const failed = await repository.listBoards()
    expect(failed.ok).toBe(false)
    if (!failed.ok) {
      expect(failed.error.kind).toBe('unavailable')
    }
    expect(await db.boards.count()).toBe(0)
    expect(await db.posts.count()).toBe(0)
    expect(await db.meta.count()).toBe(0)

    db.meta.hook('creating').unsubscribe(injected)
    const retried = await repository.listBoards()
    expect(retried.ok).toBe(true)
    if (retried.ok) {
      expect(retried.value).toHaveLength(seedBoards.length)
    }
    expect(await db.posts.count()).toBe(seedPosts.length)
  })

  it('orders boards by the fixed slug order even when stored out of order', async () => {
    const name = uniqueName()
    const db = openDatabase(name)
    await db.boards.bulkPut([...seedBoards].reverse())
    await db.meta.put({ key: 'seedVersion', value: SEED_VERSION })

    const repository = createDexieRepository(db)
    const boards = await repository.listBoards()
    expect(boards.ok).toBe(true)
    if (boards.ok) {
      expect(boards.value.map((board) => board.slug)).toEqual(CANONICAL_SLUGS)
    }
  })

  it('creates a post and its outbox row atomically with canonical fields', async () => {
    const db = openDatabase()
    const repository = createDexieRepository(db)

    const created = await repository.createPost(VALID_INPUT)
    expect(created.ok).toBe(true)
    if (!created.ok) {
      return
    }
    const post = created.value
    expect(post.mutationId).toMatch(UUID_V4)
    expect(post.boardId).toBe(VALID_INPUT.boardId)
    expect(post.authorLabel).toBe('GUEST')
    expect(post.title).toBe('A brand new thread')
    expect(post.content).toBe('Written while the network was gone.')
    expect(post.tags).toEqual([])
    expect(post.syncStatus).toBe('pending')
    expect(post.origin).toBe('local-demo')
    expect(new Date(post.clientCreatedAt).toISOString()).toBe(post.clientCreatedAt)

    const stored = await db.posts.get(post.mutationId)
    expect(stored).toEqual(post)
    const queued = await db.outbox.get(post.mutationId)
    expect(queued).toMatchObject({ attempts: 0, nextAttemptAt: 0 })
    expect(Number.isInteger(queued?.queuedAt)).toBe(true)
  })

  it('keeps a locally created post pending and queued after a real reopen', async () => {
    const name = uniqueName()
    const db = openDatabase(name)
    const repository = createDexieRepository(db)
    await repository.listBoards()

    const created = await repository.createPost(VALID_INPUT)
    expect(created.ok).toBe(true)
    if (!created.ok) {
      return
    }
    db.close()

    const reopened = openDatabase(name)
    const reopenedRepository = createDexieRepository(reopened)
    const listed = await reopenedRepository.listPostsByBoard(VALID_INPUT.boardId)
    expect(listed.ok).toBe(true)
    if (!listed.ok) {
      return
    }
    expect(listed.value.map((post) => post.mutationId)).toContain(created.value.mutationId)
    const stored = await reopened.posts.get(created.value.mutationId)
    expect(stored?.syncStatus).toBe('pending')
    expect(stored?.title).toBe('A brand new thread')

    const due = await reopenedRepository.listDueOutbox(0)
    expect(due.map((item) => item.mutationId)).toContain(created.value.mutationId)
    expect(await reopened.outbox.count()).toBe(1)
  })

  it('returns typed validation and not-found errors', async () => {
    const repository = createDexieRepository(openDatabase())

    const unknownBoard = await repository.createPost({
      boardId: crypto.randomUUID(),
      title: 'Title',
      content: 'Content',
    })
    expect(unknownBoard.ok).toBe(false)
    if (!unknownBoard.ok) {
      expect(unknownBoard.error.kind).toBe('not-found')
    }

    const missingList = await repository.listPostsByBoard(crypto.randomUUID())
    expect(missingList.ok).toBe(false)
    if (!missingList.ok) {
      expect(missingList.error.kind).toBe('not-found')
    }

    const invalid = await repository.createPost({ ...VALID_INPUT, title: '   ' })
    expect(invalid.ok).toBe(false)
    if (!invalid.ok) {
      expect(invalid.error.kind).toBe('validation')
      expect(invalid.error.fieldErrors?.title).toBeTruthy()
    }
  })

  it('lists recent posts newest first and clamps the limit', async () => {
    const db = openDatabase()
    const repository = createDexieRepository(db)

    const recent = await repository.listRecentPosts(4)
    expect(recent.ok).toBe(true)
    if (recent.ok) {
      expect(recent.value).toHaveLength(4)
      const timestamps = recent.value.map((post) => Date.parse(post.clientCreatedAt))
      expect(timestamps).toEqual([...timestamps].sort((left, right) => right - left))
    }

    const none = await repository.listRecentPosts(0)
    expect(none.ok).toBe(true)
    if (none.ok) {
      expect(none.value).toEqual([])
    }
    const notFinite = await repository.listRecentPosts(Number.NaN)
    expect(notFinite.ok).toBe(true)
    if (notFinite.ok) {
      expect(notFinite.value).toEqual([])
    }
  })

  it('rolls back the post when the outbox insert fails, then retries cleanly', async () => {
    const db = openDatabase()
    const repository = createDexieRepository(db)
    await repository.listBoards()

    const postsBefore = await db.posts.count()
    const outboxBefore = await db.outbox.count()
    const injected = () => {
      throw new Error('injected outbox failure')
    }
    db.outbox.hook('creating', injected)

    const failed = await repository.createPost(VALID_INPUT)
    expect(failed.ok).toBe(false)
    if (!failed.ok) {
      expect(failed.error.kind).toBe('unavailable')
    }
    expect(await db.posts.count()).toBe(postsBefore)
    expect(await db.outbox.count()).toBe(outboxBefore)

    db.outbox.hook('creating').unsubscribe(injected)
    const retried = await repository.createPost(VALID_INPUT)
    expect(retried.ok).toBe(true)
    expect(await db.posts.count()).toBe(postsBefore + 1)
    expect(await db.outbox.count()).toBe(outboxBefore + 1)
  })

  it('cleans a uniquely named database after a failed write', async () => {
    const name = uniqueName()
    const db = openDatabase(name)
    const repository = createDexieRepository(db)
    await repository.listBoards()

    const injected = () => {
      throw new Error('injected outbox failure')
    }
    db.outbox.hook('creating', injected)
    const failed = await repository.createPost(VALID_INPUT)
    expect(failed.ok).toBe(false)
    db.outbox.hook('creating').unsubscribe(injected)

    db.close()
    await db.delete()
    const reopened = openDatabase(name)
    expect(await reopened.posts.count()).toBe(0)
    expect(await reopened.boards.count()).toBe(0)
    expect(await reopened.meta.count()).toBe(0)
  })
})

describe('DexieRepository SyncStore', () => {
  async function seededRepository(): Promise<{
    db: GhostboardDatabase
    repository: DexieRepository
    created: Post
  }> {
    const db = openDatabase()
    const repository = createDexieRepository(db)
    await repository.listBoards()
    const created = await repository.createPost(VALID_INPUT)
    if (!created.ok) {
      throw new Error('Failed to create the fixture post.')
    }
    return { db, repository, created: created.value }
  }

  it('lists due outbox items with their pending post', async () => {
    const { repository, created } = await seededRepository()
    const due = await repository.listDueOutbox(0)
    expect(due).toHaveLength(1)
    expect(due[0]).toMatchObject({
      mutationId: created.mutationId,
      attempts: 0,
      nextAttemptAt: 0,
    })
    expect(due[0]!.post).toEqual(created)
    expect(await repository.listDueOutbox(-1)).toEqual([])
  })

  it('acknowledges a queued mutation and keeps the local origin', async () => {
    const { db, repository, created } = await seededRepository()
    const serverPost: Post = { ...created, origin: 'remote' }

    await repository.markSynced(created.mutationId, serverPost)
    const stored = await db.posts.get(created.mutationId)
    expect(stored?.syncStatus).toBe('synced')
    expect(stored?.origin).toBe('local-demo')
    expect(await db.outbox.get(created.mutationId)).toBeUndefined()
    expect(await repository.listDueOutbox(10_000)).toEqual([])
    expect(await repository.countPending()).toBe(0)
    expect(await repository.countFailed()).toBe(0)
  })

  it('rejects an unknown acknowledgement without writing a row', async () => {
    const { db, repository } = await seededRepository()
    const unknownId = crypto.randomUUID()
    const ghostPost: Post = {
      mutationId: unknownId,
      boardId: seedBoards[0]!.id,
      authorLabel: 'GUEST',
      title: 'Ghost',
      content: 'Never queued.',
      tags: [],
      clientCreatedAt: '2026-12-04T00:00:00.000Z',
      syncStatus: 'synced',
      origin: 'remote',
    }
    const before = await db.posts.count()

    await expect(repository.markSynced(unknownId, ghostPost)).rejects.toBeInstanceOf(
      SyncStoreFailure,
    )
    await expect(
      repository.markSynced(unknownId, { ...ghostPost, mutationId: crypto.randomUUID() }),
    ).rejects.toBeInstanceOf(SyncStoreFailure)
    expect(await db.posts.count()).toBe(before)
    expect(await db.posts.get(unknownId)).toBeUndefined()
  })

  it('records a retryable failure and honours nextAttemptAt', async () => {
    const { db, repository, created } = await seededRepository()

    await repository.markFailed(created.mutationId, 'network down', 1, 5_000, false)
    const stored = await db.posts.get(created.mutationId)
    expect(stored?.syncStatus).toBe('pending')
    expect(stored?.lastError).toBe('network down')
    expect(await db.outbox.get(created.mutationId)).toMatchObject({
      attempts: 1,
      nextAttemptAt: 5_000,
      lastError: 'network down',
    })
    expect(await repository.listDueOutbox(4_999)).toEqual([])
    expect(await repository.listDueOutbox(5_000)).toHaveLength(1)
    expect(await repository.countPending()).toBe(1)
  })

  it('marks a final failure as failed and excludes it even past the sentinel', async () => {
    const { db, repository, created } = await seededRepository()
    const sentinel = 86_400_000

    await repository.markFailed(created.mutationId, 'gave up', 5, sentinel, true)
    const stored = await db.posts.get(created.mutationId)
    expect(stored?.syncStatus).toBe('failed')
    expect(await repository.countPending()).toBe(0)
    expect(await repository.countFailed()).toBe(1)
    expect(await repository.listDueOutbox(sentinel + 10_000_000)).toEqual([])
  })

  it('resets a failed mutation for a manual retry', async () => {
    const { db, repository, created } = await seededRepository()
    await repository.markFailed(created.mutationId, 'gave up', 5, 86_400_000, true)

    await repository.resetForRetry(created.mutationId)
    const stored = await db.posts.get(created.mutationId)
    expect(stored?.syncStatus).toBe('pending')
    expect(stored === undefined ? true : 'lastError' in stored).toBe(false)
    expect(await db.outbox.get(created.mutationId)).toMatchObject({
      attempts: 0,
      nextAttemptAt: 0,
    })
    expect(await repository.listDueOutbox(0)).toHaveLength(1)
    expect(await repository.countFailed()).toBe(0)
  })

  it('rejects sync store writes for a mutation that was never queued', async () => {
    const { repository } = await seededRepository()
    await expect(repository.resetForRetry(crypto.randomUUID())).rejects.toBeInstanceOf(
      SyncStoreFailure,
    )
    await expect(
      repository.markFailed(crypto.randomUUID(), 'nope', 1, 0, false),
    ).rejects.toBeInstanceOf(SyncStoreFailure)
  })

  it('reports the next pending attempt and excludes terminal failures', async () => {
    const { repository, created } = await seededRepository()
    expect(await repository.getNextPendingAttemptAt()).toBe(0)

    await repository.markFailed(created.mutationId, 'retry later', 1, 5_000, false)
    expect(await repository.getNextPendingAttemptAt()).toBe(5_000)

    await repository.markFailed(created.mutationId, 'gave up', 5, 86_400_000, true)
    expect(await repository.getNextPendingAttemptAt()).toBeNull()
  })

  it('retains pending work across reopen if ACK settlement fails while deleting the outbox row', async () => {
    const { db, repository, created } = await seededRepository()
    const ack = { ...created, origin: 'remote' as const, syncStatus: 'synced' as const }
    const fault = new Error('outbox write failed')
    db.outbox.hook('deleting', () => { throw fault })

    await expect(repository.markSynced(created.mutationId, ack)).rejects.toThrow(fault.message)
    db.close()
    databases.delete(db)
    const reopened = openDatabase(db.name)
    const recovered = createDexieRepository(reopened)

    expect(await reopened.posts.get(created.mutationId)).toMatchObject({ syncStatus: 'pending' })
    expect((await recovered.listDueOutbox(0)).map(({ mutationId }) => mutationId)).toEqual([created.mutationId])
    await recovered.markSynced(created.mutationId, ack)
    expect(await reopened.posts.get(created.mutationId)).toMatchObject({ syncStatus: 'synced' })
    expect(await recovered.listQueuedMutationIds()).toEqual([])
  })

  it('lists every outstanding mutation but not acknowledged rows', async () => {
    const { repository, created } = await seededRepository()
    const terminal = await repository.createPost(VALID_INPUT)
    const acknowledged = await repository.createPost(VALID_INPUT)
    if (!terminal.ok || !acknowledged.ok) {
      throw new Error('Failed to create the fixture posts.')
    }
    await repository.markFailed(terminal.value.mutationId, 'gave up', 5, 86_400_000, true)
    await repository.markSynced(acknowledged.value.mutationId, acknowledged.value)

    const ids = await repository.listQueuedMutationIds()
    expect(ids).toHaveLength(2)
    expect(ids).toContain(created.mutationId)
    expect(ids).toContain(terminal.value.mutationId)
    expect(ids).not.toContain(acknowledged.value.mutationId)
  })

  it('upserts remote posts without overwriting pending or failed local work', async () => {
    const { db, repository, created } = await seededRepository()
    const failed = await repository.createPost({ ...VALID_INPUT, title: 'Needs a manual retry' })
    if (!failed.ok) throw new Error('Failed to create the recovery fixture.')
    await repository.markFailed(failed.value.mutationId, 'gave up', 5, 86_400_000, true)
    const remoteId = crypto.randomUUID()
    const remote: Post = {
      mutationId: remoteId,
      boardId: seedBoards[2]!.id,
      authorLabel: 'REMOTE',
      title: 'From another device',
      content: 'Pulled from the server.',
      tags: ['remote'],
      clientCreatedAt: '2026-12-03T12:00:00.000Z',
      syncStatus: 'synced',
      origin: 'remote',
    }

    await repository.upsertRemotePosts([
      remote,
      { ...created, title: 'Server overwrite' },
      { ...failed.value, title: 'Another server overwrite' },
    ])

    const inserted = await db.posts.get(remoteId)
    expect(inserted?.origin).toBe('remote')
    expect(inserted?.syncStatus).toBe('synced')
    const pending = await db.posts.get(created.mutationId)
    expect(pending?.title).toBe(created.title)
    expect(pending?.syncStatus).toBe('pending')
    expect(await db.posts.get(failed.value.mutationId)).toMatchObject({
      title: failed.value.title,
      syncStatus: 'failed',
    })
    expect((await repository.listQueuedMutationIds()).sort()).toEqual(
      [created.mutationId, failed.value.mutationId].sort(),
    )
  })

  it('updates a synced local row but preserves its origin', async () => {
    const { db, repository, created } = await seededRepository()
    await repository.markSynced(created.mutationId, created)

    await repository.upsertRemotePosts([{ ...created, title: 'Server edited title' }])
    const stored = await db.posts.get(created.mutationId)
    expect(stored?.title).toBe('Server edited title')
    expect(stored?.origin).toBe('local-demo')
    expect(stored?.syncStatus).toBe('synced')
  })

  it('observes live pending and failed counts without application polling', async () => {
    const db = openDatabase()
    const repository = createDexieRepository(db)
    await repository.listBoards()

    const initial = Promise.withResolvers<SyncCounts>()
    const afterCreate = Promise.withResolvers<SyncCounts>()
    const afterFailure = Promise.withResolvers<SyncCounts>()
    const errors: unknown[] = []
    const unsubscribe = repository.watchSyncCounts(
      (counts) => {
        if (counts.pendingCount === 0 && counts.failedCount === 0) {
          initial.resolve(counts)
        }
        if (counts.pendingCount === 1) {
          afterCreate.resolve(counts)
        }
        if (counts.failedCount === 1) {
          afterFailure.resolve(counts)
        }
      },
      (error) => errors.push(error),
    )

    try {
      expect(await initial.promise).toEqual({ pendingCount: 0, failedCount: 0 })

      const created = await repository.createPost(VALID_INPUT)
      expect(created.ok).toBe(true)
      expect(await afterCreate.promise).toEqual({ pendingCount: 1, failedCount: 0 })

      if (!created.ok) {
        return
      }
      await repository.markFailed(created.value.mutationId, 'terminal', 5, 0, true)
      expect(await afterFailure.promise).toEqual({ pendingCount: 0, failedCount: 1 })
      expect(errors).toEqual([])
    } finally {
      unsubscribe()
    }
  })
})
