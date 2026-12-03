import { describe, expect, it } from 'vitest'

import { sortPosts } from '../../src/features/posts/post-sort'
import type { Post } from '../../src/types/post'

function makePost(overrides: Partial<Post> & { mutationId: string }): Post {
  return {
    boardId: 'board-1',
    authorLabel: 'GUEST',
    title: 'Title',
    content: 'Content',
    tags: [],
    clientCreatedAt: '2026-01-01T00:00:00.000Z',
    syncStatus: null,
    origin: 'mock-seed',
    ...overrides,
  }
}

describe('sortPosts', () => {
  it('returns the newest post first by parsed epoch milliseconds', () => {
    const older = makePost({ mutationId: 'older', clientCreatedAt: '2026-01-01T00:00:00.000Z' })
    const newer = makePost({ mutationId: 'newer', clientCreatedAt: '2026-02-01T00:00:00.000Z' })

    expect(sortPosts([older, newer]).map((post) => post.mutationId)).toEqual(['newer', 'older'])
  })

  it('compares parsed instants rather than the timestamp string', () => {
    // "2025..." sorts before "2026..." as a string, but its parsed instant is later.
    const offset = makePost({
      mutationId: 'offset',
      clientCreatedAt: '2025-12-31T23:00:00-02:00',
    })
    const utc = makePost({ mutationId: 'utc', clientCreatedAt: '2026-01-01T00:00:00.000Z' })

    expect(sortPosts([utc, offset]).map((post) => post.mutationId)).toEqual(['offset', 'utc'])
  })

  it('breaks ties by UTF-16 code-unit mutationId order, not locale order', () => {
    const upper = makePost({ mutationId: 'A', clientCreatedAt: '2026-01-01T00:00:00.000Z' })
    const lower = makePost({ mutationId: 'a', clientCreatedAt: '2026-01-01T00:00:00.000Z' })

    // localeCompare would order "a" before "A" in most locales; code units put "A" first.
    expect('A' < 'a').toBe(true)
    expect(sortPosts([lower, upper]).map((post) => post.mutationId)).toEqual(['A', 'a'])
  })

  it('treats two formats of the same instant as equal and falls back to the id', () => {
    const zulu = makePost({ mutationId: 'b', clientCreatedAt: '2026-01-01T00:00:00.000Z' })
    const offset = makePost({ mutationId: 'a', clientCreatedAt: '2026-01-01T00:00:00+00:00' })

    expect(Date.parse(zulu.clientCreatedAt)).toBe(Date.parse(offset.clientCreatedAt))
    expect(sortPosts([zulu, offset]).map((post) => post.mutationId)).toEqual(['a', 'b'])
  })

  it('does not mutate the input array', () => {
    const first = makePost({ mutationId: 'first', clientCreatedAt: '2026-01-01T00:00:00.000Z' })
    const second = makePost({ mutationId: 'second', clientCreatedAt: '2026-02-01T00:00:00.000Z' })
    const input = [first, second]
    const snapshot = [...input]

    sortPosts(input)

    expect(input).toEqual(snapshot)
    expect(input[0]).toBe(first)
  })

  it('returns an empty array for empty input', () => {
    expect(sortPosts([])).toEqual([])
  })
})
