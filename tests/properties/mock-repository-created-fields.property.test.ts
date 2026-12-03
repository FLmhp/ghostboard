import fc from 'fast-check'
import { expect, it } from 'vitest'

import { createMockRepository } from '../../src/db/repositories/mock-repository'
import { seedBoards, seedPosts } from '../../src/db/repositories/seed-data'
import { validatePostInput } from '../../src/lib/post-validator'
import { postInputArbitrary } from './arbitraries'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const validInputArbitrary = postInputArbitrary.filter((input) => validatePostInput(input).valid)

// Feature: ghostboard-shell, Property 6: Created posts have a fresh unique id and correct derived fields
// Validates: Requirements 4.11, 4.12
it('Property 6: created posts have a fresh unique id and correct derived fields', async () => {
  await fc.assert(
    fc.asyncProperty(validInputArbitrary, async (input) => {
      const repository = createMockRepository(seedBoards, seedPosts)
      const existingIds = new Set(seedPosts.map((post) => post.mutationId))

      const created = await repository.createPost({
        boardId: seedBoards[1]!.id,
        title: input.title,
        content: input.content,
      })

      expect(created.ok).toBe(true)
      if (!created.ok) {
        return
      }

      const post = created.value
      expect(post.mutationId).toMatch(UUID_V4)
      expect(existingIds.has(post.mutationId)).toBe(false)
      expect(post.authorLabel).toBe('GUEST')
      expect(post.tags).toEqual([])
      expect(post.origin).toBe('local-demo')
      expect(post.syncStatus).toBeNull()
    }),
    { numRuns: 100 },
  )
})
