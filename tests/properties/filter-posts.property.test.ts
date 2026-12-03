import fc from 'fast-check'
import { expect, it } from 'vitest'

import { filterPostsByBoard } from '../../src/db/repositories/filter-posts'
import type { Post } from '../../src/types/post'
import { postArbitrary, shuffleWithSeed } from './arbitraries'

interface MixedScenario {
  boardId: string
  posts: Post[]
  /** Positions in `posts` that belong to `boardId`, in the population's order. */
  expectedIndexes: number[]
}

/**
 * Builds a population that always contains at least one post for the requested
 * board and at least one outsider for a different board, then interleaves them
 * with a deterministic, generated shuffle. The expected positions are tracked
 * as the population is assembled rather than recomputed with a filter, so the
 * oracle does not call the function under test.
 */
const mixedScenarioArbitrary: fc.Arbitrary<MixedScenario> = fc
  .tuple(
    fc.uuid(),
    fc.uuid(),
    fc.array(postArbitrary, { minLength: 1, maxLength: 8 }),
    fc.array(postArbitrary, { minLength: 1, maxLength: 8 }),
    fc.integer({ min: 0, max: 0x7fffffff }),
  )
  .map(([boardId, rawOutsiderId, targetedPosts, outsiderPosts, seed]) => {
    const outsiderBoardId = rawOutsiderId === boardId ? `${rawOutsiderId}0` : rawOutsiderId
    const records = [
      ...targetedPosts.map((post) => ({ post: { ...post, boardId }, isTargeted: true })),
      ...outsiderPosts.map((post) => ({
        post: { ...post, boardId: outsiderBoardId },
        isTargeted: false,
      })),
    ]
    const shuffled = shuffleWithSeed(records, seed)
    return {
      boardId,
      posts: shuffled.map((record) => record.post),
      expectedIndexes: shuffled.flatMap((record, index) => (record.isTargeted ? [index] : [])),
    }
  })

// Feature: ghostboard-shell, Property 9: Board filter returns exactly that board's posts
// Validates: Requirements 2.4
it('Property 9: the board filter returns exactly that board\u2019s posts', () => {
  fc.assert(
    fc.property(mixedScenarioArbitrary, ({ boardId, posts, expectedIndexes }) => {
      const filtered = filterPostsByBoard(posts, boardId)

      // Guard the generator itself: the population is genuinely mixed.
      expect(expectedIndexes.length).toBeGreaterThan(0)
      expect(expectedIndexes.length).toBeLessThan(posts.length)

      // Nontrivial oracle: exact positions and identities, not just deep equality.
      expect(filtered).toHaveLength(expectedIndexes.length)
      expectedIndexes.forEach((postIndex, resultIndex) => {
        expect(filtered[resultIndex]).toBe(posts[postIndex])
      })
      for (const post of filtered) {
        expect(post.boardId).toBe(boardId)
      }

      const expectedMutationIds = new Set(
        expectedIndexes.map((postIndex) => posts[postIndex]!.mutationId),
      )
      for (const post of posts) {
        if (!expectedMutationIds.has(post.mutationId)) {
          expect(filtered.some((candidate) => candidate.mutationId === post.mutationId)).toBe(false)
        }
      }
    }),
    { numRuns: 100 },
  )
})

it('Property 9: a board with no matching posts yields an empty array', () => {
  fc.assert(
    fc.property(
      fc.uuid(),
      fc.uuid(),
      fc.array(postArbitrary, { maxLength: 12 }),
      (boardId, rawOutsiderId, posts) => {
        const outsiderBoardId = rawOutsiderId === boardId ? `${rawOutsiderId}0` : rawOutsiderId
        const outsiders = posts.map((post) => ({ ...post, boardId: outsiderBoardId }))

        expect(outsiders).toHaveLength(posts.length)
        expect(filterPostsByBoard(outsiders, boardId)).toEqual([])
      },
    ),
    { numRuns: 100 },
  )
})

it('Property 9: an empty population yields an empty array for any board', () => {
  fc.assert(
    fc.property(fc.uuid(), (boardId) => {
      expect(filterPostsByBoard([], boardId)).toEqual([])
    }),
    { numRuns: 100 },
  )
})
