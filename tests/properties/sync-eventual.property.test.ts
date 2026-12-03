import 'fake-indexeddb/auto'

import fc from 'fast-check'
import { expect, it } from 'vitest'

import { GhostboardDatabase } from '../../src/db/database'
import { createDexieRepository } from '../../src/db/repositories/dexie-repository'
import { seedBoards } from '../../src/db/repositories/seed-data'
import { validatePostInput } from '../../src/lib/post-validator'
import {
  createSyncEngine,
  RETRY_DELAYS_MS,
  type SyncReport,
} from '../../src/services/sync-engine'
import type { Post } from '../../src/types/post'
import { postInputArbitrary } from './arbitraries'

const FIXED_NOW = Date.parse('2026-12-04T00:00:00.000Z')
const MAX_ROUNDS = 40

const validInputArbitrary = postInputArbitrary.filter((input) => validatePostInput(input).valid)

interface ScenarioEntry {
  input: { title: string; content: string }
  failures: number
}

const scenarioArbitrary: fc.Arbitrary<ScenarioEntry[]> = fc
  .record({
    inputs: fc.array(validInputArbitrary, { minLength: 1, maxLength: 3 }),
    budgets: fc.array(fc.integer({ min: 0, max: 7 }), { minLength: 1, maxLength: 3 }),
  })
  .map(({ inputs, budgets }) =>
    inputs.map((input, index) => ({ input, failures: budgets[index] ?? 0 })),
  )

interface FakeServerTransport {
  server: Map<string, Post>
  readonly successfulPushes: number
  pushPost(post: Post): Promise<{ ok: true; value: Post } | { ok: false; error: { kind: 'unavailable'; message: string } }>
  pullPosts(): Promise<{ ok: true; value: Post[] }>
}

/**
 * Per-mutation finite failure budget: the first `failures` pushes fail, every
 * later push is acknowledged idempotently by primary key.
 */
function createFakeServerTransport(
  created: readonly Post[],
  failures: readonly number[],
): FakeServerTransport {
  const remaining = new Map(created.map((post, index) => [post.mutationId, failures[index] ?? 0]))
  const server = new Map<string, Post>()
  let successfulPushes = 0

  return {
    server,
    get successfulPushes() {
      return successfulPushes
    },
    async pushPost(post: Post) {
      const left = remaining.get(post.mutationId) ?? 0
      if (left > 0) {
        remaining.set(post.mutationId, left - 1)
        return { ok: false as const, error: { kind: 'unavailable' as const, message: 'offline' } }
      }
      const existing = server.get(post.mutationId)
      if (existing === undefined) {
        server.set(post.mutationId, { ...post, origin: 'remote', syncStatus: 'synced' })
      }
      successfulPushes += 1
      return { ok: true as const, value: { ...server.get(post.mutationId)! } }
    },
    async pullPosts() {
      return { ok: true as const, value: [] }
    },
  }
}

// Feature: idempotent-sync, Property: finite failures recover to exactly one synced row per mutation
it(
  'Property: every queued mutation eventually syncs exactly once under a finite failure budget',
  async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArbitrary, async (scenario) => {
        const name = `ghostboard-sync-prop-${crypto.randomUUID()}`
        const db = new GhostboardDatabase(name)
        const repository = createDexieRepository(db)

        try {
          await repository.listBoards()

          const created: Post[] = []
          for (let index = 0; index < scenario.length; index += 1) {
            const entry = scenario[index]!
            const result = await repository.createPost({
              boardId: seedBoards[index % seedBoards.length]!.id,
              ...entry.input,
            })
            if (!result.ok) {
              throw new Error(`createPost rejected a filtered valid input: ${result.error.message}`)
            }
            created.push(result.value)
          }

          const transport = createFakeServerTransport(
            created,
            scenario.map((entry) => entry.failures),
          )
          let now = FIXED_NOW
          const engine = createSyncEngine({
            store: repository,
            transport,
            clock: () => now,
          })

          let lastSuccess: string | null = null
          let terminalResets = 0
          let rounds = 0

          while (rounds < MAX_ROUNDS) {
            rounds += 1
            const report: SyncReport = await engine.sync()

            const storedPosts = await db.posts.bulkGet(created.map((post) => post.mutationId))
            const queued = await db.outbox.bulkGet(created.map((post) => post.mutationId))
            let outstanding = 0
            let failedRows = 0
            for (let index = 0; index < created.length; index += 1) {
              const stored = storedPosts[index]
              expect(stored).toBeDefined()
              if (stored?.syncStatus === 'synced') {
                // Acknowledged mutations must not linger in the outbox.
                expect(queued[index]).toBeUndefined()
                continue
              }
              // Unacknowledged work is never deleted from posts or outbox.
              expect(queued[index]).toBeDefined()
              outstanding += 1
              if (stored?.syncStatus === 'failed') {
                failedRows += 1
              }
            }

            for (const item of await db.outbox.toArray()) {
              expect(item.attempts).toBeLessThanOrEqual(5)
            }

            if (report.failed > 0 || report.error !== null) {
              // A failed round never fabricates a new success timestamp.
              expect(report.lastSyncedAt).toBe(lastSuccess)
            } else {
              lastSuccess = report.lastSyncedAt
            }

            if (outstanding === 0) {
              break
            }

            if (failedRows > 0) {
              // Only an explicit global retry can revive terminal rows.
              const manual = await engine.retryAll()
              terminalResets += 1
              now = manual.nextAttemptAt ?? now + RETRY_DELAYS_MS[0]
              continue
            }

            now = report.nextAttemptAt ?? now + RETRY_DELAYS_MS[0]
          }

          expect(rounds).toBeLessThan(MAX_ROUNDS)
          expect(terminalResets).toBeLessThanOrEqual(1)
          expect(transport.server.size).toBe(created.length)
          expect(transport.successfulPushes).toBe(created.length)
          expect(await db.outbox.count()).toBe(0)

          for (const post of created) {
            const stored = await db.posts.get(post.mutationId)
            expect(stored?.syncStatus).toBe('synced')
          }
        } finally {
          db.close()
          await GhostboardDatabase.delete(name)
        }
      }),
      { numRuns: 100 },
    )
  },
  180_000,
)
