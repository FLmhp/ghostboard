import { describe, expect, it } from 'vitest'

import {
  applyCreateResult,
  getDraft,
  setDraft,
  type DraftMap,
} from '../../src/features/posts/draft-store'
import type { RepositoryErrorKind, RepositoryResult } from '../../src/db/repositories/post-repository'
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

function errorResult(kind: RepositoryErrorKind): RepositoryResult<Post> {
  return { ok: false, error: { kind, message: `${kind} failed` } }
}

const drafts: DraftMap = {
  b1: { title: 'one', content: 'body one' },
  b2: { title: 'two', content: 'body two' },
}

describe('draft store', () => {
  it('returns an empty draft for an unknown board', () => {
    expect(getDraft(drafts, 'missing')).toEqual({ title: '', content: '' })
  })

  it('sets one board draft without touching the others', () => {
    const next = setDraft(drafts, 'b3', { title: 'three', content: 'body three' })

    expect(next.b3).toEqual({ title: 'three', content: 'body three' })
    expect(next.b1).toBe(drafts.b1)
    expect(next.b2).toBe(drafts.b2)
  })

  it.each<RepositoryErrorKind>(['validation', 'not-found', 'unavailable'])(
    'leaves every draft unchanged for a %s error',
    (kind) => {
      const next = applyCreateResult(drafts, 'b1', errorResult(kind))

      expect(next).toBe(drafts)
      expect(next.b1).toEqual({ title: 'one', content: 'body one' })
    },
  )

  it('clears only the submitted board draft on success', () => {
    const next = applyCreateResult(drafts, 'b1', { ok: true, value: post })

    expect(next.b1).toEqual({ title: '', content: '' })
    expect(next.b2).toBe(drafts.b2)
  })

  it('clears a draft for a board that is not the active one', () => {
    const next = applyCreateResult(drafts, 'b2', { ok: true, value: post })

    expect(next.b2).toEqual({ title: '', content: '' })
    expect(next.b1).toBe(drafts.b1)
  })
})
