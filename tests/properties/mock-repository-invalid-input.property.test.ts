import fc from 'fast-check'
import { expect, it } from 'vitest'

import {
  createMockRepository,
  type MockRepository,
} from '../../src/db/repositories/mock-repository'
import { seedBoards } from '../../src/db/repositories/seed-data'
import type { Post } from '../../src/types/post'
import { postArbitrary } from './arbitraries'

const TITLE_LIMIT = 100
const CONTENT_LIMIT = 2000

type InvalidField = 'title' | 'content'

interface InvalidInputCase {
  title: string
  content: string
  invalidFields: readonly InvalidField[]
}

const validTextArbitrary = fc.string({ maxLength: 60 }).map((value) => `${value.trim()}x`)

const invalidTitleArbitrary = fc.constantFrom(
  '',
  ' ',
  '\n\t ',
  'a'.repeat(101),
  '\u{1f600}'.repeat(101),
  `  ${'a'.repeat(101)}  `,
)

const invalidContentArbitrary = fc.constantFrom(
  '',
  '   ',
  'a'.repeat(2001),
  '\u{1f600}'.repeat(2001),
  `  ${'a'.repeat(2001)}  `,
)

/** Built from independent rules, never by filtering through validatePostInput. */
const invalidInputArbitrary: fc.Arbitrary<InvalidInputCase> = fc.oneof(
  fc
    .tuple(invalidTitleArbitrary, validTextArbitrary)
    .map(
      ([title, content]): InvalidInputCase => ({
        title,
        content,
        invalidFields: ['title'],
      }),
    ),
  fc
    .tuple(validTextArbitrary, invalidContentArbitrary)
    .map(
      ([title, content]): InvalidInputCase => ({
        title,
        content,
        invalidFields: ['content'],
      }),
    ),
  fc
    .tuple(invalidTitleArbitrary, invalidContentArbitrary)
    .map(
      ([title, content]): InvalidInputCase => ({
        title,
        content,
        invalidFields: ['title', 'content'],
      }),
    ),
)

async function readAllBoards(repository: MockRepository): Promise<Map<string, Post[]>> {
  const snapshot = new Map<string, Post[]>()
  for (const board of seedBoards) {
    const result = await repository.listPostsByBoard(board.id)
    expect(result.ok).toBe(true)
    if (result.ok) {
      snapshot.set(board.id, structuredClone(result.value))
    }
  }
  return snapshot
}

// Feature: ghostboard-shell, Property 4: Invalid input never reaches the repository's stored data
// Validates: Requirements 4.13
it('Property 4: invalid input is rejected without storing a post', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 0, max: seedBoards.length - 1 }),
      fc.array(postArbitrary, { minLength: 1, maxLength: 6 }),
      invalidInputArbitrary,
      async (boardIndex, generatedPosts, input) => {
        const boardId = seedBoards[boardIndex]!.id

        const computedInvalidFields = (['title', 'content'] as const).filter((field) => {
          const limit = field === 'title' ? TITLE_LIMIT : CONTENT_LIMIT
          const count = Array.from((field === 'title' ? input.title : input.content).trim()).length
          return count < 1 || count > limit
        })
        expect(computedInvalidFields).toEqual([...input.invalidFields])
        expect(computedInvalidFields.length).toBeGreaterThan(0)

        const seededPosts = generatedPosts.map((post) => ({ ...post, boardId }))
        const repository = createMockRepository(seedBoards, seededPosts)
        const before = await readAllBoards(repository)
        const beforeIds = new Set((before.get(boardId) ?? []).map((post) => post.mutationId))
        expect(beforeIds.size).toBe(seededPosts.length)

        const result = await repository.createPost({
          boardId,
          title: input.title,
          content: input.content,
        })

        expect(result.ok).toBe(false)
        if (!result.ok) {
          expect(result.error.kind).toBe('validation')
          for (const field of input.invalidFields) {
            expect(result.error.fieldErrors?.[field]).toBeDefined()
          }
        }

        const after = await readAllBoards(repository)
        expect(after).toEqual(before)
        expect(new Set((after.get(boardId) ?? []).map((post) => post.mutationId))).toEqual(
          beforeIds,
        )
      },
    ),
    { numRuns: 100 },
  )
})
