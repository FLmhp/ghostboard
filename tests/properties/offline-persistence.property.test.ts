import 'fake-indexeddb/auto'

import fc from 'fast-check'
import { expect, it } from 'vitest'

import { GhostboardDatabase } from '../../src/db/database'
import { createDexieRepository } from '../../src/db/repositories/dexie-repository'
import { seedBoards } from '../../src/db/repositories/seed-data'
import { validatePostInput } from '../../src/lib/post-validator'
import { postInputArbitrary } from './arbitraries'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

const validInputArbitrary = postInputArbitrary.filter((input) => validatePostInput(input).valid)
const boardIdArbitrary = fc.constantFrom(...seedBoards.map((board) => board.id))

// Feature: offline-first-posting, Property: a committed post survives a reopen as pending
it(
  'Property: created posts persist with their outbox row after reopening the database',
  async () => {
    const name = `ghostboard-prop-persist-${crypto.randomUUID()}`
    const opened: GhostboardDatabase[] = []

    try {
      await fc.assert(
        fc.asyncProperty(validInputArbitrary, boardIdArbitrary, async (input, boardId) => {
          const db = new GhostboardDatabase(name)
          opened.push(db)
          const repository = createDexieRepository(db)

          const created = await repository.createPost({ boardId, ...input })
          expect(created.ok).toBe(true)
          if (!created.ok) {
            return
          }

          const post = created.value
          expect(post.mutationId).toMatch(UUID_V4)
          expect(post.boardId).toBe(boardId)
          expect(post.authorLabel).toBe('GUEST')
          expect(post.title).toBe(input.title.trim())
          expect(post.content).toBe(input.content.trim())
          expect(post.tags).toEqual([])
          expect(post.clientCreatedAt).toBe(new Date(post.clientCreatedAt).toISOString())
          expect(post.syncStatus).toBe('pending')
          expect(post.origin).toBe('local-demo')

          db.close()
          const reopened = new GhostboardDatabase(name)
          opened.push(reopened)
          const stored = await reopened.posts.get(post.mutationId)
          expect(stored).toEqual(post)
          expect(stored?.syncStatus).toBe('pending')
          expect(stored === undefined ? true : 'lastError' in stored).toBe(false)

          const queued = await reopened.outbox.get(post.mutationId)
          expect(queued).toMatchObject({ attempts: 0, nextAttemptAt: 0 })
          reopened.close()
        }),
        { numRuns: 100 },
      )
    } finally {
      for (const db of opened) {
        db.close()
      }
      await GhostboardDatabase.delete(name)
    }
  },
  120_000,
)

// Feature: offline-first-posting, Property: a failed outbox insert rolls the post back
it(
  'Property: a failing outbox write leaves no half-written post and can be retried',
  async () => {
    const name = `ghostboard-prop-rollback-${crypto.randomUUID()}`
    const db = new GhostboardDatabase(name)
    const repository = createDexieRepository(db)

    try {
      await repository.listBoards()

      await fc.assert(
        fc.asyncProperty(validInputArbitrary, boardIdArbitrary, async (input, boardId) => {
          const postsBefore = await db.posts.count()
          const outboxBefore = await db.outbox.count()
          const injected = () => {
            throw new Error('injected outbox failure')
          }
          db.outbox.hook('creating', injected)

          try {
            const failed = await repository.createPost({ boardId, ...input })
            expect(failed.ok).toBe(false)
            if (!failed.ok) {
              expect(failed.error.kind).toBe('unavailable')
            }
          } finally {
            db.outbox.hook('creating').unsubscribe(injected)
          }

          expect(await db.posts.count()).toBe(postsBefore)
          expect(await db.outbox.count()).toBe(outboxBefore)

          const retried = await repository.createPost({ boardId, ...input })
          expect(retried.ok).toBe(true)
          if (!retried.ok) {
            return
          }
          expect(await db.posts.count()).toBe(postsBefore + 1)
          expect(await db.outbox.count()).toBe(outboxBefore + 1)
          expect(await db.posts.get(retried.value.mutationId)).toEqual(retried.value)
        }),
        { numRuns: 100 },
      )
    } finally {
      db.close()
      await db.delete()
    }
  },
  120_000,
)
