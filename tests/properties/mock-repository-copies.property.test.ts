import fc from 'fast-check'
import { expect, it } from 'vitest'

import { createMockRepository } from '../../src/db/repositories/mock-repository'
import { seedBoards } from '../../src/db/repositories/seed-data'
import type { Post } from '../../src/types/post'
import { postArbitrary } from './arbitraries'

const BOARD_ID = seedBoards[3]!.id
const PROBE_TAG = 'probe-tag'

/** Every generated post has at least one tag, so a shallow copy is observable. */
const generatedPostArbitrary: fc.Arbitrary<Post> = postArbitrary.map((post) => ({
  ...post,
  boardId: BOARD_ID,
  tags: [...post.tags, PROBE_TAG],
}))

/** A valid input whose trimmed form is exactly `value.trim() + 'x'`. */
const validTextArbitrary = fc.string({ maxLength: 60 }).map((value) => `${value.trim()}x`)

// Feature: ghostboard-shell, Property 8: Repository results are defensive copies
// Validates: Requirements 6.10
it('Property 8: list results are deep defensive copies of generated posts and tags', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(generatedPostArbitrary, { minLength: 1, maxLength: 8 }),
      async (generatedPosts) => {
        const repository = createMockRepository(seedBoards, generatedPosts)

        const first = await repository.listPostsByBoard(BOARD_ID)
        expect(first.ok).toBe(true)
        if (!first.ok) {
          return
        }

        expect(first.value).toHaveLength(generatedPosts.length)
        expect(first.value.every((post) => post.boardId === BOARD_ID)).toBe(true)
        expect(first.value.every((post) => post.tags.length > 0)).toBe(true)

        const snapshot = structuredClone(first.value)

        // Mutate top-level fields, the nested tag arrays, and the result array.
        for (const post of first.value) {
          post.title = `mutated-${post.title}`
          post.tags.push('mutated-tag')
          post.tags[0] = 'mutated-first-tag'
        }
        first.value.reverse()

        const second = await repository.listPostsByBoard(BOARD_ID)
        expect(second.ok).toBe(true)
        if (!second.ok) {
          return
        }

        expect(second.value).toHaveLength(snapshot.length)
        const storedById = new Map(second.value.map((post) => [post.mutationId, post]))
        for (const original of snapshot) {
          expect(storedById.get(original.mutationId)).toEqual(original)
        }
        const storedTags = second.value.flatMap((post) => post.tags)
        expect(storedTags).not.toContain('mutated-tag')
        expect(storedTags).not.toContain('mutated-first-tag')
      },
    ),
    { numRuns: 100 },
  )
})

it('Property 8: create results are defensive copies with an independent tag array', async () => {
  await fc.assert(
    fc.asyncProperty(validTextArbitrary, validTextArbitrary, async (title, content) => {
      const repository = createMockRepository(seedBoards, [])

      const created = await repository.createPost({ boardId: BOARD_ID, title, content })
      expect(created.ok).toBe(true)
      if (!created.ok) {
        return
      }

      const expectedTitle = created.value.title
      const expectedContent = created.value.content
      expect(created.value.tags).toEqual([])

      created.value.title = 'mutated-title'
      created.value.content = 'mutated-content'
      created.value.tags.push('mutated-tag')

      const listed = await repository.listPostsByBoard(BOARD_ID)
      expect(listed.ok).toBe(true)
      if (!listed.ok) {
        return
      }

      const stored = listed.value.find((post) => post.mutationId === created.value.mutationId)
      expect(stored).toBeDefined()
      if (stored === undefined) {
        return
      }

      expect(stored).not.toBe(created.value)
      expect(stored.title).toBe(expectedTitle)
      expect(stored.content).toBe(expectedContent)
      expect(stored.tags).toEqual([])
    }),
    { numRuns: 100 },
  )
})
