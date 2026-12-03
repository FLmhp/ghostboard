import fc from 'fast-check'
import { expect, it } from 'vitest'

import { createMockRepository, type MockRepository } from '../../src/db/repositories/mock-repository'
import { seedBoards, seedPosts } from '../../src/db/repositories/seed-data'
import { validatePostInput } from '../../src/lib/post-validator'
import { postInputArbitrary } from './arbitraries'

const validInputArbitrary = postInputArbitrary.filter((input) => validatePostInput(input).valid)
const unknownBoardArbitrary = fc
  .uuid()
  .filter((id) => !seedBoards.some((board) => board.id === id))

async function countAllPosts(repository: MockRepository): Promise<number> {
  let total = 0
  for (const board of seedBoards) {
    const result = await repository.listPostsByBoard(board.id)
    if (result.ok) {
      total += result.value.length
    }
  }
  return total
}

// Feature: ghostboard-shell, Property 7: Unknown board id is rejected without side effects
// Validates: Requirements 6.6
it('Property 7: an unknown board id is rejected without side effects', async () => {
  await fc.assert(
    fc.asyncProperty(unknownBoardArbitrary, validInputArbitrary, async (boardId, input) => {
      const repository = createMockRepository(seedBoards, seedPosts)
      const before = await countAllPosts(repository)

      const created = await repository.createPost({
        boardId,
        title: input.title,
        content: input.content,
      })
      expect(created.ok).toBe(false)
      if (!created.ok) {
        expect(created.error.kind).toBe('not-found')
      }

      const listed = await repository.listPostsByBoard(boardId)
      expect(listed.ok).toBe(false)
      if (!listed.ok) {
        expect(listed.error.kind).toBe('not-found')
      }

      expect(await countAllPosts(repository)).toBe(before)
    }),
    { numRuns: 100 },
  )
})
