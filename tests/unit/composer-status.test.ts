import { describe, expect, it } from 'vitest'

import {
  applySubmitResult,
  getComposerStatus,
  setComposerStatus,
  type ComposerStatusMap,
} from '../../src/features/posts/composer-status'
import type { RepositoryResult } from '../../src/db/repositories/post-repository'
import type { Post } from '../../src/types/post'

const post: Post = {
  mutationId: '00000000-0000-4000-8000-0000000000aa',
  boardId: 'b1',
  authorLabel: 'GUEST',
  title: 'Title',
  content: 'Content',
  tags: [],
  clientCreatedAt: '2026-12-04T00:00:00.000Z',
  syncStatus: null,
  origin: 'local-demo',
}

const statuses: ComposerStatusMap = {
  b1: { submitting: true, fieldErrors: {}, submitError: 'previous failure' },
  b2: { submitting: false, fieldErrors: { title: 'Title is required.' } },
}

describe('composer status store', () => {
  it('returns an idle status for an unknown board', () => {
    expect(getComposerStatus(statuses, 'missing')).toEqual({
      submitting: false,
      fieldErrors: {},
    })
  })

  it('sets one board status without touching another', () => {
    const next = setComposerStatus(statuses, 'b3', { submitting: true, fieldErrors: {} })

    expect(next.b3).toEqual({ submitting: true, fieldErrors: {} })
    expect(next.b1).toBe(statuses.b1)
    expect(next.b2).toBe(statuses.b2)
  })

  it('clears the whole status for the target board on success', () => {
    const next = applySubmitResult(statuses, 'b1', { ok: true, value: post })

    expect(next.b1).toEqual({ submitting: false, fieldErrors: {} })
    expect(next.b2).toBe(statuses.b2)
  })

  it('populates fieldErrors from a validation error and keeps submitError', () => {
    const result: RepositoryResult<Post> = {
      ok: false,
      error: {
        kind: 'validation',
        message: 'invalid',
        fieldErrors: { content: 'Content is required.' },
      },
    }

    const next = applySubmitResult(statuses, 'b1', result)

    expect(next.b1).toEqual({
      submitting: false,
      fieldErrors: { content: 'Content is required.' },
      submitError: 'previous failure',
    })
  })

  it.each(['not-found', 'unavailable'] as const)(
    'sets submitError for a %s error and keeps fieldErrors',
    (kind) => {
      const result: RepositoryResult<Post> = {
        ok: false,
        error: { kind, message: 'Post was not created' },
      }

      const next = applySubmitResult(statuses, 'b2', result)

      expect(next.b2).toEqual({
        submitting: false,
        fieldErrors: { title: 'Title is required.' },
        submitError: 'Post was not created',
      })
      expect(next.b1).toBe(statuses.b1)
    },
  )

  it('never writes to a board other than the target', () => {
    const next = applySubmitResult(statuses, 'b1', {
      ok: false,
      error: { kind: 'unavailable', message: 'nope' },
    })

    expect(next.b1).not.toBe(statuses.b1)
    expect(next.b2).toBe(statuses.b2)
  })
})
