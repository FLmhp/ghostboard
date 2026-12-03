import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import {
  applyCreateResult,
  setDraft,
  type Draft,
  type DraftMap,
} from '../../src/features/posts/draft-store'
import {
  applySubmitResult,
  getComposerStatus,
  setComposerStatus,
  type ComposerStatus,
  type ComposerStatusMap,
} from '../../src/features/posts/composer-status'
import type {
  RepositoryErrorKind,
  RepositoryResult,
} from '../../src/db/repositories/post-repository'
import type { Post } from '../../src/types/post'

const BOARD_IDS = ['board-a', 'board-b', 'board-c'] as const

const boardIdArbitrary = fc.constantFrom(...BOARD_IDS)
const draftArbitrary: fc.Arbitrary<Draft> = fc.record({
  title: fc.string({ maxLength: 20 }),
  content: fc.string({ maxLength: 40 }),
})
const statusArbitrary: fc.Arbitrary<ComposerStatus> = fc.record(
  {
    submitting: fc.boolean(),
    fieldErrors: fc.record(
      {
        title: fc.string({ minLength: 1, maxLength: 10 }),
        content: fc.string({ minLength: 1, maxLength: 10 }),
      },
      { requiredKeys: [] },
    ),
    submitError: fc.string({ minLength: 1, maxLength: 20 }),
  },
  { requiredKeys: ['submitting', 'fieldErrors'] },
)

const errorKindArbitrary = fc.constantFrom<RepositoryErrorKind>(
  'validation',
  'not-found',
  'unavailable',
)

const postArbitrary: fc.Arbitrary<Post> = fc.record({
  mutationId: fc.uuid(),
  boardId: boardIdArbitrary,
  authorLabel: fc.constant('GUEST'),
  title: fc.string({ minLength: 1, maxLength: 100 }),
  content: fc.string({ minLength: 1, maxLength: 2000 }),
  tags: fc.constant<string[]>([]),
  clientCreatedAt: fc.constant('2026-12-04T00:00:00.000Z'),
  syncStatus: fc.constant(null),
  origin: fc.constant<'local-demo'>('local-demo'),
})

const resultArbitrary: fc.Arbitrary<RepositoryResult<Post>> = fc.oneof(
  fc.record({ ok: fc.constant(true as const), value: postArbitrary }),
  fc
    .record({
      ok: fc.constant(false as const),
      kind: errorKindArbitrary,
      message: fc.string({ minLength: 1, maxLength: 30 }),
    })
    .map(
      ({ kind, message }): RepositoryResult<Post> => ({
        ok: false,
        error:
          kind === 'validation'
            ? { kind, message, fieldErrors: { title: 'Title is required.' } }
            : { kind, message },
      }),
    ),
)

const draftsArbitrary: fc.Arbitrary<DraftMap> = fc.dictionary(boardIdArbitrary, draftArbitrary)
const statusesArbitrary: fc.Arbitrary<ComposerStatusMap> = fc.dictionary(
  boardIdArbitrary,
  statusArbitrary,
)

function assertOtherEntriesUnchanged<T>(
  before: Readonly<Record<string, T>>,
  after: Readonly<Record<string, T>>,
  target: string,
): void {
  for (const boardId of BOARD_IDS) {
    if (boardId === target) {
      continue
    }
    expect(after[boardId]).toEqual(before[boardId])
  }
}

// Feature: ghostboard-shell, Property 13: Composer draft and status updates never cross boards
// Validates: Requirements 4.17, 4.18, 4.19
describe('Property 13: draft and status isolation across boards', () => {
  it('changes only the target board entry for draft operations', () => {
    fc.assert(
      fc.property(
        draftsArbitrary,
        boardIdArbitrary,
        draftArbitrary,
        resultArbitrary,
        (drafts, boardId, draft, result) => {
          const afterSet = setDraft(drafts, boardId, draft)
          expect(afterSet[boardId]).toEqual(draft)
          assertOtherEntriesUnchanged(drafts, afterSet, boardId)

          const afterCreate = applyCreateResult(drafts, boardId, result)
          assertOtherEntriesUnchanged(drafts, afterCreate, boardId)
          if (result.ok) {
            expect(afterCreate[boardId]).toEqual({ title: '', content: '' })
          } else {
            expect(afterCreate[boardId]).toEqual(drafts[boardId])
          }
        },
      ),
      { numRuns: 100 },
    )
  })

  it('changes only the target board entry for composer status operations', () => {
    fc.assert(
      fc.property(
        statusesArbitrary,
        boardIdArbitrary,
        statusArbitrary,
        resultArbitrary,
        (statuses, boardId, status, result) => {
          const afterSet = setComposerStatus(statuses, boardId, status)
          expect(afterSet[boardId]).toEqual(status)
          assertOtherEntriesUnchanged(statuses, afterSet, boardId)

          const before = getComposerStatus(statuses, boardId)
          const afterSubmit = applySubmitResult(statuses, boardId, result)
          assertOtherEntriesUnchanged(statuses, afterSubmit, boardId)

          const applied = getComposerStatus(afterSubmit, boardId)
          expect(applied.submitting).toBe(false)
          if (result.ok) {
            expect(applied.fieldErrors).toEqual({})
            expect(applied.submitError).toBeUndefined()
          } else if (result.error.kind === 'validation') {
            expect(applied.fieldErrors).toEqual(result.error.fieldErrors ?? {})
            expect(applied.submitError).toBe(before.submitError)
          } else {
            expect(applied.fieldErrors).toEqual(before.fieldErrors)
            expect(applied.submitError).toBe(result.error.message)
          }
        },
      ),
      { numRuns: 100 },
    )
  })
})
