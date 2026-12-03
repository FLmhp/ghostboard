import { describe, expect, it, vi } from 'vitest'

import type { OutboxItem } from '../../src/db/database'
import type { RepositoryResult } from '../../src/db/repositories/post-repository'
import type {
  QueuedPost,
  SyncStore,
} from '../../src/db/repositories/sync-store'
import { SyncStoreFailure } from '../../src/db/repositories/sync-store'
import {
  createSyncEngine,
  RETRY_DELAYS_MS,
  SYNC_ERROR_MESSAGES,
  TERMINAL_RETRY_MS,
  type SyncEvent,
  type SyncReport,
} from '../../src/services/sync-engine'
import type { Post } from '../../src/types/post'
import { FIXED_NOW } from './helpers/fixed-clock'

const BOARD_ID = '00000000-0000-4000-8000-000000000001'

function makePost(overrides: Partial<Post> = {}): Post {
  return {
    mutationId: crypto.randomUUID(),
    boardId: BOARD_ID,
    authorLabel: 'GUEST',
    title: 'A title',
    content: 'Some content',
    tags: [],
    clientCreatedAt: '2026-12-04T00:00:00.000Z',
    syncStatus: 'pending',
    origin: 'local-demo',
    ...overrides,
  }
}

function serverAck(post: Post): Post {
  return { ...post, syncStatus: 'synced', origin: 'remote' }
}

interface MemoryFaults {
  markSynced: (() => never) | null
  markFailed: (() => never) | null
  resetForRetry: (() => never) | null
  listDueOutbox: (() => never) | null
  listQueuedMutationIds: (() => never) | null
  getNextPendingAttemptAt: (() => never) | null
}

/**
 * In-memory mirror of the durable store contract. The Dexie implementation is
 * covered separately; this seam lets engine tests inject faults and observe
 * the exact ordering of reset and acknowledgement calls.
 */
class MemoryStore implements SyncStore {
  readonly posts = new Map<string, Post>()
  readonly outbox = new Map<string, OutboxItem>()
  readonly calls: string[] = []
  readonly faults: MemoryFaults = {
    markSynced: null,
    markFailed: null,
    resetForRetry: null,
    listDueOutbox: null,
    listQueuedMutationIds: null,
    getNextPendingAttemptAt: null,
  }

  queue(post: Post, overrides: Partial<OutboxItem> = {}): void {
    this.posts.set(post.mutationId, { ...post, syncStatus: 'pending' })
    this.outbox.set(post.mutationId, {
      mutationId: post.mutationId,
      queuedAt: 0,
      attempts: 0,
      nextAttemptAt: 0,
      ...overrides,
    })
  }

  fail(mutationId: string, attempts: number, nextAttemptAt: number): void {
    const post = this.posts.get(mutationId)
    const queued = this.outbox.get(mutationId)
    if (post === undefined || queued === undefined) {
      throw new Error('Missing fixture')
    }
    this.posts.set(mutationId, { ...post, syncStatus: 'failed', lastError: 'gave up' })
    this.outbox.set(mutationId, {
      ...queued,
      attempts,
      nextAttemptAt,
      lastError: 'gave up',
    })
  }

  statusOf(mutationId: string): string | undefined {
    return this.posts.get(mutationId)?.syncStatus ?? undefined
  }

  async listDueOutbox(at: number): Promise<QueuedPost[]> {
    if (this.faults.listDueOutbox !== null) {
      this.faults.listDueOutbox()
    }
    const due: QueuedPost[] = []
    for (const item of this.outbox.values()) {
      if (item.nextAttemptAt > at) {
        continue
      }
      const post = this.posts.get(item.mutationId)
      if (post === undefined || post.syncStatus !== 'pending') {
        continue
      }
      due.push({ ...item, post })
    }
    return due.sort((left, right) => left.queuedAt - right.queuedAt)
  }

  async getNextPendingAttemptAt(): Promise<number | null> {
    if (this.faults.getNextPendingAttemptAt !== null) {
      this.faults.getNextPendingAttemptAt()
    }
    let next: number | null = null
    for (const item of this.outbox.values()) {
      if (this.posts.get(item.mutationId)?.syncStatus !== 'pending') {
        continue
      }
      if (next === null || item.nextAttemptAt < next) {
        next = item.nextAttemptAt
      }
    }
    return next
  }

  async listQueuedMutationIds(): Promise<string[]> {
    if (this.faults.listQueuedMutationIds !== null) {
      this.faults.listQueuedMutationIds()
    }
    return [...this.outbox.keys()]
  }

  async markSynced(mutationId: string, serverPost: Post): Promise<void> {
    this.calls.push(`markSynced:${mutationId}`)
    if (this.faults.markSynced !== null) {
      this.faults.markSynced()
    }
    if (serverPost.mutationId !== mutationId) {
      throw new SyncStoreFailure('invalid-post', 'Mismatched acknowledgement')
    }
    if (!this.outbox.has(mutationId)) {
      throw new SyncStoreFailure('not-queued', 'Not queued')
    }
    const existing = this.posts.get(mutationId)
    if (existing === undefined) {
      throw new SyncStoreFailure('unknown-post', 'Missing post')
    }
    this.posts.set(mutationId, {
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
    this.outbox.delete(mutationId)
  }

  async markFailed(
    mutationId: string,
    error: string,
    attempts: number,
    nextAttemptAt: number,
    final: boolean,
  ): Promise<void> {
    this.calls.push(`markFailed:${mutationId}:${attempts}`)
    if (this.faults.markFailed !== null) {
      this.faults.markFailed()
    }
    const queued = this.outbox.get(mutationId)
    if (queued === undefined) {
      throw new SyncStoreFailure('not-queued', 'Not queued')
    }
    const existing = this.posts.get(mutationId)
    if (existing === undefined) {
      throw new SyncStoreFailure('unknown-post', 'Missing post')
    }
    this.outbox.set(mutationId, { ...queued, attempts, nextAttemptAt, lastError: error })
    this.posts.set(mutationId, {
      ...existing,
      syncStatus: final ? 'failed' : 'pending',
      lastError: error,
    })
  }

  async resetForRetry(mutationId: string): Promise<void> {
    this.calls.push(`reset:${mutationId}`)
    if (this.faults.resetForRetry !== null) {
      this.faults.resetForRetry()
    }
    const queued = this.outbox.get(mutationId)
    if (queued === undefined) {
      throw new SyncStoreFailure('not-queued', 'Already settled')
    }
    const existing = this.posts.get(mutationId)
    if (existing === undefined) {
      throw new SyncStoreFailure('unknown-post', 'Missing post')
    }
    this.outbox.set(mutationId, {
      mutationId,
      queuedAt: queued.queuedAt,
      attempts: 0,
      nextAttemptAt: 0,
    })
    this.posts.set(mutationId, {
      mutationId,
      boardId: existing.boardId,
      authorLabel: existing.authorLabel,
      title: existing.title,
      content: existing.content,
      tags: [...existing.tags],
      clientCreatedAt: existing.clientCreatedAt,
      syncStatus: 'pending',
      origin: existing.origin,
    })
  }

  async upsertRemotePosts(incoming: Post[]): Promise<void> {
    for (const post of incoming) {
      const existing = this.posts.get(post.mutationId)
      if (existing?.syncStatus === 'pending' || existing?.syncStatus === 'failed') {
        continue
      }
      this.posts.set(post.mutationId, {
        ...post,
        syncStatus: 'synced',
        origin: existing === undefined ? 'remote' : existing.origin,
      })
    }
  }

  async countPending(): Promise<number> {
    let count = 0
    for (const post of this.posts.values()) {
      if (post.syncStatus === 'pending') {
        count += 1
      }
    }
    return count
  }

  async countFailed(): Promise<number> {
    let count = 0
    for (const post of this.posts.values()) {
      if (post.syncStatus === 'failed') {
        count += 1
      }
    }
    return count
  }

  watchSyncCounts(): () => void {
    return () => {}
  }
}

function failingTransport(message = 'The server is unreachable.') {
  return {
    pushPost: vi.fn(
      async (): Promise<RepositoryResult<Post>> => ({
        ok: false,
        error: { kind: 'unavailable', message },
      }),
    ),
    pullPosts: vi.fn(async (): Promise<RepositoryResult<Post[]>> => ({ ok: true, value: [] })),
  }
}

function succeedingTransport() {
  return {
    pushPost: vi.fn(
      async (post: Post): Promise<RepositoryResult<Post>> => ({
        ok: true,
        value: serverAck(post),
      }),
    ),
    pullPosts: vi.fn(async (): Promise<RepositoryResult<Post[]>> => ({ ok: true, value: [] })),
  }
}

function setup(transport: {
  pushPost: (post: Post) => Promise<RepositoryResult<Post>>
  pullPosts: () => Promise<RepositoryResult<Post[]>>
}) {
  const store = new MemoryStore()
  const clock = { value: FIXED_NOW }
  const events: SyncEvent[] = []
  const engine = createSyncEngine({
    store,
    transport,
    clock: () => clock.value,
    onEvent: (event) => events.push(event),
  })
  return { store, clock, events, engine }
}

describe('createSyncEngine single-flight rounds', () => {
  it('shares one in-flight round between concurrent sync calls', async () => {
    const transport = succeedingTransport()
    const { store, engine } = setup(transport)
    const post = makePost()
    store.queue(post)

    const first = engine.sync()
    const second = engine.sync()
    expect(second).toBe(first)

    const report = await first
    expect(report.pushed).toBe(1)
    expect(report.pulled).toBe(0)
    expect(report.error).toBeNull()
    expect(transport.pushPost).toHaveBeenCalledTimes(1)
    expect(transport.pullPosts).toHaveBeenCalledTimes(1)
  })

  it('serializes a manual retry after the active round and dedupes concurrent retries', async () => {
    const gate = Promise.withResolvers<void>()
    const blocked = makePost()
    const store = new MemoryStore()
    const transport = {
      pushPost: vi.fn(async (post: Post): Promise<RepositoryResult<Post>> => {
        store.calls.push(`push:${post.mutationId}`)
        if (post.mutationId === blocked.mutationId) {
          await gate.promise
        }
        return { ok: true, value: serverAck(post) }
      }),
      pullPosts: vi.fn(async (): Promise<RepositoryResult<Post[]>> => ({ ok: true, value: [] })),
    }
    const engine = createSyncEngine({ store, transport, clock: () => FIXED_NOW })
    const failed = makePost()
    store.queue(blocked)
    store.queue(failed)
    store.fail(failed.mutationId, 5, FIXED_NOW + TERMINAL_RETRY_MS)

    const activeRound = engine.sync()
    const firstRetry = engine.retry(failed.mutationId)
    const secondRetry = engine.retry(failed.mutationId)
    expect(secondRetry).toBe(firstRetry)
    expect(firstRetry).not.toBe(activeRound)

    gate.resolve()
    const activeReport = await activeRound
    expect(activeReport.pushed).toBe(1)
    expect(activeReport.error).toBeNull()

    const retryReport = await firstRetry
    expect(retryReport.pushed).toBe(1)
    expect(retryReport.error).toBeNull()
    expect(store.statusOf(failed.mutationId)).toBe('synced')
    expect(store.outbox.size).toBe(0)
    const resetEntry = `reset:${failed.mutationId}`
    expect(store.calls.filter((entry) => entry === resetEntry)).toHaveLength(1)
    expect(store.calls.indexOf(`push:${blocked.mutationId}`)).toBeLessThan(
      store.calls.indexOf(resetEntry),
    )
    expect(store.calls.indexOf(resetEntry)).toBeLessThan(
      store.calls.indexOf(`push:${failed.mutationId}`),
    )
  })

  it('honours due time for ordinary sync while retryAll resets outstanding work', async () => {
    const transport = succeedingTransport()
    const { store, engine } = setup(transport)
    const waiting = makePost()
    store.queue(waiting, { attempts: 4, nextAttemptAt: FIXED_NOW + RETRY_DELAYS_MS[1] })

    const ordinary = await engine.sync()
    expect(ordinary.pushed).toBe(0)
    expect(ordinary.failed).toBe(0)
    expect(ordinary.lastSyncedAt).toBe(new Date(FIXED_NOW).toISOString())
    expect(ordinary.nextAttemptAt).toBe(FIXED_NOW + RETRY_DELAYS_MS[1])
    expect(transport.pushPost).not.toHaveBeenCalled()

    const manual = await engine.retryAll()
    expect(manual.pushed).toBe(1)
    expect(manual.nextAttemptAt).toBeNull()
    expect(store.statusOf(waiting.mutationId)).toBe('synced')
    expect(store.outbox.size).toBe(0)
    expect(transport.pushPost).toHaveBeenCalledTimes(1)
  })

  it('resets both pending backoff and failed rows for a global manual retry', async () => {
    const transport = succeedingTransport()
    const { store, engine } = setup(transport)
    const waiting = makePost()
    const terminal = makePost()
    store.queue(waiting, { attempts: 2, nextAttemptAt: FIXED_NOW + RETRY_DELAYS_MS[2] })
    store.queue(terminal)
    store.fail(terminal.mutationId, 5, FIXED_NOW + TERMINAL_RETRY_MS)

    const report = await engine.retryAll()
    expect(report.pushed).toBe(2)
    expect(report.failed).toBe(0)
    expect(report.error).toBeNull()
    expect(store.statusOf(waiting.mutationId)).toBe('synced')
    expect(store.statusOf(terminal.mutationId)).toBe('synced')
    expect(store.outbox.size).toBe(0)
  })

  it('ignores a retry for a row acknowledged before the round starts', async () => {
    const transport = succeedingTransport()
    const { store, engine } = setup(transport)
    const post = makePost()
    store.queue(post)
    await engine.sync()

    const report = await engine.retry(post.mutationId)
    expect(report.pushed).toBe(0)
    expect(report.error).toBeNull()
    expect(report.lastSyncedAt).toBe(new Date(FIXED_NOW).toISOString())
    expect(transport.pullPosts).toHaveBeenCalledTimes(2)
  })
})

describe('createSyncEngine settlement interleaving', () => {
  it('joins a round started in the settlement gap instead of overlapping pushed work', async () => {
    const firstGate = Promise.withResolvers<void>()
    const blocked = makePost()
    const failed = makePost()
    const store = new MemoryStore()
    let failedPushCalls = 0
    let concurrentFailedPushes = 0
    let maxConcurrentFailedPushes = 0
    let pullCalls = 0
    let concurrentPulls = 0
    let maxConcurrentPulls = 0

    const transport = {
      pushPost: vi.fn(async (post: Post): Promise<RepositoryResult<Post>> => {
        store.calls.push(`push:${post.mutationId}`)
        if (post.mutationId === blocked.mutationId) {
          await firstGate.promise
        }
        if (post.mutationId === failed.mutationId) {
          failedPushCalls += 1
          concurrentFailedPushes += 1
          maxConcurrentFailedPushes = Math.max(maxConcurrentFailedPushes, concurrentFailedPushes)
          // One microtask hop so an overlapping round's push of the same
          // mutation is observably in flight at the same time.
          await Promise.resolve()
          concurrentFailedPushes -= 1
        }
        return { ok: true, value: serverAck(post) }
      }),
      pullPosts: vi.fn(async (): Promise<RepositoryResult<Post[]>> => {
        pullCalls += 1
        concurrentPulls += 1
        maxConcurrentPulls = Math.max(maxConcurrentPulls, concurrentPulls)
        await Promise.resolve()
        concurrentPulls -= 1
        return { ok: true, value: [] }
      }),
    }

    const engine = createSyncEngine({ store, transport, clock: () => FIXED_NOW })
    store.queue(blocked)
    store.queue(failed)
    store.fail(failed.mutationId, 5, FIXED_NOW + TERMINAL_RETRY_MS)

    const activeRound = engine.sync()
    // A consumer reaction on the active round reaches the single-flight gate in
    // the settlement tick, before the retry follow-up callback queued after it.
    const gapSync = activeRound.then(() => engine.sync())
    const followUp = engine.retry(failed.mutationId)
    expect(followUp).not.toBe(activeRound)

    firstGate.resolve()
    const [activeReport, gapReport, followUpReport] = await Promise.all([
      activeRound,
      gapSync,
      followUp,
    ])

    // Before the gate fix, the follow-up started a second round that pushed the
    // same due mutation as the gap round and pulled alongside it.
    expect(failedPushCalls).toBe(1)
    expect(maxConcurrentFailedPushes).toBe(1)
    expect(pullCalls).toBe(2)
    expect(maxConcurrentPulls).toBe(1)
    expect(activeReport.pushed).toBe(1)
    expect(activeReport.failed).toBe(0)
    expect(gapReport.pushed).toBe(1)
    expect(gapReport.failed).toBe(0)
    expect(gapReport.error).toBeNull()
    expect(followUpReport.pushed).toBe(1)
    expect(followUpReport.error).toBeNull()
    expect(store.calls.filter((entry) => entry === `reset:${failed.mutationId}`)).toHaveLength(1)
    expect(
      store.calls.filter((entry) => entry === `markSynced:${failed.mutationId}`),
    ).toHaveLength(1)
    expect(store.statusOf(failed.mutationId)).toBe('synced')
    expect(store.outbox.size).toBe(0)
  })

  it('drains a retry queued in the settlement gap in the reserved follow-up round', async () => {
    const firstGate = Promise.withResolvers<void>()
    const blocked = makePost()
    const firstFailed = makePost()
    const secondFailed = makePost()
    const store = new MemoryStore()
    const pushCounts = new Map<string, number>()
    let pullCalls = 0
    let concurrentPulls = 0
    let maxConcurrentPulls = 0

    const transport = {
      pushPost: vi.fn(async (post: Post): Promise<RepositoryResult<Post>> => {
        store.calls.push(`push:${post.mutationId}`)
        pushCounts.set(post.mutationId, (pushCounts.get(post.mutationId) ?? 0) + 1)
        if (post.mutationId === blocked.mutationId) {
          await firstGate.promise
        }
        return { ok: true, value: serverAck(post) }
      }),
      pullPosts: vi.fn(async (): Promise<RepositoryResult<Post[]>> => {
        pullCalls += 1
        concurrentPulls += 1
        maxConcurrentPulls = Math.max(maxConcurrentPulls, concurrentPulls)
        await Promise.resolve()
        concurrentPulls -= 1
        return { ok: true, value: [] }
      }),
    }

    const engine = createSyncEngine({ store, transport, clock: () => FIXED_NOW })
    store.queue(blocked)
    store.queue(firstFailed)
    store.queue(secondFailed)
    store.fail(firstFailed.mutationId, 5, FIXED_NOW + TERMINAL_RETRY_MS)
    store.fail(secondFailed.mutationId, 5, FIXED_NOW + TERMINAL_RETRY_MS)

    const activeRound = engine.sync()
    // Both continuations run after the active round settles but before the
    // follow-up callback chained by retry() below. The gap sync joins the
    // reserved follow-up, and the gap retry must be drained by that same round.
    const gapSync = activeRound.then(() => engine.sync())
    const gapRetry = activeRound.then(() => engine.retry(secondFailed.mutationId))
    const followUp = engine.retry(firstFailed.mutationId)

    firstGate.resolve()
    const [activeReport, gapSyncReport, gapRetryReport, followUpReport] = await Promise.all([
      activeRound,
      gapSync,
      gapRetry,
      followUp,
    ])

    // One reserved round drains both resets; no reset is left without a round.
    expect(pushCounts.get(firstFailed.mutationId)).toBe(1)
    expect(pushCounts.get(secondFailed.mutationId)).toBe(1)
    expect(
      store.calls.filter((entry) => entry === `reset:${firstFailed.mutationId}`),
    ).toHaveLength(1)
    expect(
      store.calls.filter((entry) => entry === `reset:${secondFailed.mutationId}`),
    ).toHaveLength(1)
    expect(store.statusOf(firstFailed.mutationId)).toBe('synced')
    expect(store.statusOf(secondFailed.mutationId)).toBe('synced')
    expect(store.outbox.size).toBe(0)
    expect(activeReport.pushed).toBe(1)
    expect(gapSyncReport.pushed).toBe(2)
    expect(gapRetryReport.pushed).toBe(2)
    expect(followUpReport.pushed).toBe(2)
    expect(pullCalls).toBe(2)
    expect(maxConcurrentPulls).toBe(1)
  })
})

describe('createSyncEngine concurrent-tab settlement', () => {
  it('treats a failure write for a mutation another tab acknowledged as settled and finishes the round', async () => {
    const racy = makePost()
    const other = makePost()
    const transport = {
      pushPost: vi.fn(
        async (post: Post): Promise<RepositoryResult<Post>> =>
          post.mutationId === racy.mutationId
            ? { ok: false, error: { kind: 'unavailable', message: 'offline' } }
            : { ok: true, value: serverAck(post) },
      ),
      pullPosts: vi.fn(async (): Promise<RepositoryResult<Post[]>> => ({ ok: true, value: [] })),
    }
    const store = new MemoryStore()
    const engine = createSyncEngine({ store, transport, clock: () => FIXED_NOW })
    store.queue(racy)
    store.queue(other)
    store.faults.markFailed = () => {
      // Another tab acknowledged and removed the row before this failure write.
      store.posts.set(racy.mutationId, { ...serverAck(racy), origin: 'local-demo' })
      store.outbox.delete(racy.mutationId)
      throw new SyncStoreFailure('not-queued', 'Acknowledged by another tab')
    }

    const report = await engine.sync()
    expect(report.failed).toBe(0)
    expect(report.pushed).toBe(2)
    expect(report.error).toBeNull()
    expect(report.lastSyncedAt).toBe(new Date(FIXED_NOW).toISOString())
    expect(report.nextAttemptAt).toBeNull()
    expect(store.statusOf(racy.mutationId)).toBe('synced')
    expect(store.statusOf(other.mutationId)).toBe('synced')
    expect(store.outbox.size).toBe(0)
    expect(store.calls).toContain(`markFailed:${racy.mutationId}:1`)
    expect(store.calls).toContain(`markSynced:${other.mutationId}`)
    expect(transport.pushPost).toHaveBeenCalledTimes(2)
    expect(transport.pullPosts).toHaveBeenCalledTimes(1)
  })

  it('still aborts the round when the failure write hits a real storage fault', async () => {
    const transport = failingTransport()
    const { store, engine } = setup(transport)
    const first = makePost()
    const second = makePost()
    store.queue(first)
    store.queue(second)
    store.faults.markFailed = () => {
      throw new SyncStoreFailure('unknown-post', 'Post vanished')
    }

    const report = await engine.sync()
    expect(report.error).toBe(SYNC_ERROR_MESSAGES.storage)
    expect(report.failed).toBe(1)
    expect(report.pushed).toBe(0)
    expect(report.lastSyncedAt).toBeNull()
    expect(report.nextAttemptAt).toBeNull()
    expect(transport.pushPost).toHaveBeenCalledTimes(1)
    expect(transport.pullPosts).not.toHaveBeenCalled()
    expect(store.statusOf(first.mutationId)).toBe('pending')
    expect(store.statusOf(second.mutationId)).toBe('pending')
    expect(store.outbox.size).toBe(2)
  })
})

describe('createSyncEngine backoff and terminal failure', () => {
  it('applies 5s, 15s, 45s and 2m delays, then fails terminally without a fifth delay', async () => {
    const transport = failingTransport()
    const { store, clock, engine } = setup(transport)
    const post = makePost()
    store.queue(post)

    // Literal expected delays: a production-constant change must fail here.
    const expectedDelays = [5_000, 15_000, 45_000, 120_000] as const

    for (let attempt = 1; attempt <= expectedDelays.length; attempt += 1) {
      const report = await engine.sync()
      const expectedDelay = expectedDelays[attempt - 1]!
      expect(report.failed).toBe(1)
      expect(report.pushed).toBe(0)
      expect(report.error).toBe('The server is unreachable.')
      expect(report.lastSyncedAt).toBeNull()
      expect(report.nextAttemptAt).toBe(clock.value + expectedDelay)
      expect(store.statusOf(post.mutationId)).toBe('pending')
      expect(store.outbox.get(post.mutationId)).toMatchObject({
        attempts: attempt,
        nextAttemptAt: clock.value + expectedDelay,
      })
      clock.value = clock.value + expectedDelay
    }

    const terminalAt = clock.value
    const terminal = await engine.sync()
    expect(terminal.failed).toBe(1)
    expect(terminal.lastSyncedAt).toBeNull()
    expect(terminal.nextAttemptAt).toBeNull()
    expect(store.statusOf(post.mutationId)).toBe('failed')
    expect(store.outbox.get(post.mutationId)).toMatchObject({
      attempts: 5,
      nextAttemptAt: terminalAt + TERMINAL_RETRY_MS,
    })
    expect(transport.pushPost).toHaveBeenCalledTimes(5)

    clock.value = terminalAt + TERMINAL_RETRY_MS + 1
    const afterMarker = await engine.sync()
    expect(afterMarker.failed).toBe(0)
    expect(afterMarker.pushed).toBe(0)
    expect(afterMarker.nextAttemptAt).toBeNull()
    expect(transport.pushPost).toHaveBeenCalledTimes(5)
  })

  it('emits one syncing event per attempt and one settled event per round', async () => {
    const transport = failingTransport()
    const { store, events, engine } = setup(transport)
    const post = makePost()
    store.queue(post)

    const report = await engine.sync()
    expect(events).toEqual([
      { type: 'syncing', mutationId: post.mutationId },
      { type: 'settled', report },
    ])
    const settled = events[1] as { type: 'settled'; report: SyncReport }
    expect(settled.report.nextAttemptAt).toBe(FIXED_NOW + 5_000)
  })
})

describe('createSyncEngine acknowledgement safety', () => {
  it('keeps the row queued and does not count a failed local ACK as a push failure', async () => {
    const transport = succeedingTransport()
    const { store, events, engine } = setup(transport)
    const post = makePost()
    store.queue(post)
    store.faults.markSynced = () => {
      throw new Error('storage is down')
    }

    const report = await engine.sync()
    expect(report.pushed).toBe(0)
    expect(report.failed).toBe(0)
    expect(report.error).toBe(SYNC_ERROR_MESSAGES.storage)
    expect(report.lastSyncedAt).toBeNull()
    expect(report.nextAttemptAt).toBeNull()
    expect(store.statusOf(post.mutationId)).toBe('pending')
    expect(store.outbox.get(post.mutationId)).toMatchObject({ attempts: 0, nextAttemptAt: 0 })
    expect(transport.pullPosts).not.toHaveBeenCalled()
    expect(events.at(-1)).toEqual({ type: 'settled', report })

    store.faults.markSynced = null
    const retried = await engine.retry(post.mutationId)
    expect(retried.pushed).toBe(1)
    expect(retried.error).toBeNull()
    expect(store.statusOf(post.mutationId)).toBe('synced')
    expect(store.outbox.size).toBe(0)
    expect(transport.pushPost).toHaveBeenCalledTimes(2)
    expect(transport.pushPost.mock.calls[0]![0].mutationId).toBe(post.mutationId)
    expect(transport.pushPost.mock.calls[1]![0].mutationId).toBe(post.mutationId)
  })

  it('treats an ACK already committed by another tab as settled, not as a fault', async () => {
    const transport = succeedingTransport()
    const { store, engine } = setup(transport)
    const post = makePost()
    store.queue(post)

    // The other tab committed the ACK and removed the outbox row between our
    // push and our local transaction.
    store.faults.markSynced = () => {
      store.posts.set(post.mutationId, { ...serverAck(post), origin: 'local-demo' })
      store.outbox.delete(post.mutationId)
      throw new SyncStoreFailure('not-queued', 'Acknowledged by another tab')
    }

    const report = await engine.sync()
    expect(report.pushed).toBe(1)
    expect(report.failed).toBe(0)
    expect(report.error).toBeNull()
    expect(report.lastSyncedAt).toBe(new Date(FIXED_NOW).toISOString())
    expect(store.statusOf(post.mutationId)).toBe('synced')
    expect(store.outbox.size).toBe(0)
    expect(transport.pullPosts).toHaveBeenCalledTimes(1)
  })

  it('rejects a mismatched acknowledgement without deleting the queued row', async () => {
    const transport = {
      pushPost: vi.fn(
        async (post: Post): Promise<RepositoryResult<Post>> => ({
          ok: true,
          value: { ...post, mutationId: crypto.randomUUID() },
        }),
      ),
      pullPosts: vi.fn(async (): Promise<RepositoryResult<Post[]>> => ({ ok: true, value: [] })),
    }
    const { store, engine } = setup(transport)
    const post = makePost()
    store.queue(post)

    const report = await engine.sync()
    expect(report.pushed).toBe(0)
    expect(report.failed).toBe(1)
    expect(report.error).toBe(SYNC_ERROR_MESSAGES.ackMismatch)
    expect(report.lastSyncedAt).toBeNull()
    expect(store.statusOf(post.mutationId)).toBe('pending')
    expect(store.outbox.get(post.mutationId)).toMatchObject({
      attempts: 1,
      nextAttemptAt: FIXED_NOW + RETRY_DELAYS_MS[0],
    })
    expect(store.calls.some((call) => call.startsWith('markSynced:'))).toBe(false)
  })

  it('keeps unsent work when the transport throws instead of returning a result', async () => {
    const transport = {
      pushPost: vi.fn(async (): Promise<RepositoryResult<Post>> => {
        throw new Error('socket hang up')
      }),
      pullPosts: vi.fn(async (): Promise<RepositoryResult<Post[]>> => ({ ok: true, value: [] })),
    }
    const { store, engine } = setup(transport)
    const post = makePost()
    store.queue(post)

    const report = await engine.sync()
    expect(report.failed).toBe(1)
    expect(report.error).toBe(SYNC_ERROR_MESSAGES.network)
    expect(store.outbox.get(post.mutationId)).toMatchObject({ attempts: 1 })
    expect(store.statusOf(post.mutationId)).toBe('pending')
  })

  it('reports a pull failure without discarding pushed work or claiming success', async () => {
    const transport = {
      pushPost: vi.fn(
        async (post: Post): Promise<RepositoryResult<Post>> => ({
          ok: true,
          value: serverAck(post),
        }),
      ),
      pullPosts: vi.fn(
        async (): Promise<RepositoryResult<Post[]>> => ({
          ok: false,
          error: { kind: 'unavailable', message: 'Pull failed.' },
        }),
      ),
    }
    const { store, engine } = setup(transport)
    const post = makePost()
    store.queue(post)

    const report = await engine.sync()
    expect(report.pushed).toBe(1)
    expect(report.failed).toBe(0)
    expect(report.pulled).toBe(0)
    expect(report.error).toBe('Pull failed.')
    expect(report.lastSyncedAt).toBeNull()
    expect(report.nextAttemptAt).toBeNull()
    expect(store.statusOf(post.mutationId)).toBe('synced')
  })

  it('keeps the previous success timestamp through a failed round', async () => {
    const transport = succeedingTransport()
    const { store, clock, engine } = setup(transport)
    const first = makePost()
    store.queue(first)
    const successAt = new Date(clock.value).toISOString()
    const succeeded = await engine.sync()
    expect(succeeded.lastSyncedAt).toBe(successAt)

    clock.value += 60_000
    const second = makePost()
    store.queue(second)
    transport.pushPost.mockImplementationOnce(
      async (): Promise<RepositoryResult<Post>> => ({
        ok: false,
        error: { kind: 'unavailable', message: 'offline' },
      }),
    )
    const failed = await engine.sync()
    expect(failed.failed).toBe(1)
    expect(failed.lastSyncedAt).toBe(successAt)
  })

  it('never arms a busy timer when listing due work fails', async () => {
    const transport = succeedingTransport()
    const { store, engine } = setup(transport)
    store.queue(makePost())
    store.faults.listDueOutbox = () => {
      throw new Error('database closed')
    }

    const report = await engine.sync()
    expect(report.error).toBe(SYNC_ERROR_MESSAGES.storage)
    expect(report.nextAttemptAt).toBeNull()
    expect(report.pushed).toBe(0)
    expect(report.failed).toBe(0)
    expect(transport.pullPosts).not.toHaveBeenCalled()
  })

  it('does not claim a success timestamp when the settlement read fails', async () => {
    const transport = succeedingTransport()
    const { store, engine } = setup(transport)
    store.queue(makePost())
    store.faults.getNextPendingAttemptAt = () => {
      throw new Error('database closed')
    }

    const report = await engine.sync()
    expect(report.pushed).toBe(1)
    expect(report.error).toBe(SYNC_ERROR_MESSAGES.storage)
    expect(report.lastSyncedAt).toBeNull()
    expect(report.nextAttemptAt).toBeNull()
  })

  it('dedupes a global manual retry requested during an active round', async () => {
    const gate = Promise.withResolvers<void>()
    const blocked = makePost()
    const store = new MemoryStore()
    const transport = {
      pushPost: vi.fn(async (post: Post): Promise<RepositoryResult<Post>> => {
        if (post.mutationId === blocked.mutationId) {
          await gate.promise
        }
        return { ok: true, value: serverAck(post) }
      }),
      pullPosts: vi.fn(async (): Promise<RepositoryResult<Post[]>> => ({ ok: true, value: [] })),
    }
    const engine = createSyncEngine({ store, transport, clock: () => FIXED_NOW })
    const waiting = makePost()
    store.queue(blocked)
    store.queue(waiting, { attempts: 2, nextAttemptAt: FIXED_NOW + RETRY_DELAYS_MS[2] })

    const activeRound = engine.sync()
    const firstRetryAll = engine.retryAll()
    const secondRetryAll = engine.retryAll()
    expect(secondRetryAll).toBe(firstRetryAll)
    expect(firstRetryAll).not.toBe(activeRound)

    gate.resolve()
    const activeReport = await activeRound
    expect(activeReport.pushed).toBe(1)

    const manual = await firstRetryAll
    expect(manual.pushed).toBe(1)
    expect(manual.failed).toBe(0)
    expect(manual.nextAttemptAt).toBeNull()
    expect(store.statusOf(waiting.mutationId)).toBe('synced')
    expect(store.outbox.size).toBe(0)
  })
})
