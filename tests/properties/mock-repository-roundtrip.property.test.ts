import fc from 'fast-check'
import { expect, it } from 'vitest'

import { createMockRepository } from '../../src/db/repositories/mock-repository'
import { seedBoards } from '../../src/db/repositories/seed-data'
import { validatePostInput } from '../../src/lib/post-validator'
import { postInputArbitrary } from './arbitraries'

const validInputArbitrary = postInputArbitrary.filter((input) => validatePostInput(input).valid)

// Feature: ghostboard-shell, Property 5: Post creation round-trips through the repository
// Validates: Requirements 6.11
it('Property 5: creation round-trips through the repository', async () => {
  await fc.assert(
    fc.asyncProperty(validInputArbitrary, async (input) => {
      const repository = createMockRepository(seedBoards, [])
      const boardId = seedBoards[0]!.id

      const created = await repository.createPost({ boardId, title: input.title, content: input.content })
      expect(created.ok).toBe(true)
      if (!created.ok) {
        return
      }

      const listed = await repository.listPostsByBoard(boardId)
      expect(listed.ok).toBe(true)
      if (!listed.ok) {
        return
      }

      const matches = listed.value.filter(
        (post) => post.mutationId === created.value.mutationId,
      )
      expect(matches).toHaveLength(1)
      const match = matches[0]!
      expect(match.boardId).toBe(boardId)
      expect(match.title).toBe(input.title.trim())
      expect(match.content).toBe(input.content.trim())
    }),
    { numRuns: 100 },
  )
})
