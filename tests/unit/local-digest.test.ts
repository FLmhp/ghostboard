import { describe, expect, it } from 'vitest'

import { buildLocalDigest, sanitizeDigestText } from '../../src/features/digest/local-digest'
import type { Post } from '../../src/types/post'

const BASE_TIME = Date.UTC(2026, 11, 4, 9, 0, 0)
const BOARD_ID = '00000000-0000-4000-8000-000000000004'
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

function uuid(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
}

function post(index: number, overrides: Partial<Post> = {}): Post {
  return {
    mutationId: uuid(index),
    boardId: BOARD_ID,
    authorLabel: 'GUEST',
    title: `Note ${index}`,
    content: '',
    tags: [],
    clientCreatedAt: new Date(BASE_TIME + index * 60_000).toISOString(),
    syncStatus: 'pending',
    origin: 'local-demo',
    ...overrides,
  }
}

const GENERATED_AT = '2026-12-04T09:30:00.000Z'

describe('buildLocalDigest', () => {
  it('is deterministic and orders sources newest first', () => {
    const posts = [post(1), post(3), post(2)]
    const first = buildLocalDigest(posts, GENERATED_AT)
    const second = buildLocalDigest(posts, GENERATED_AT)

    expect(second).toEqual(first)
    expect(first.sources.map((source) => source.title)).toEqual(['Note 3', 'Note 2', 'Note 1'])
    expect(first.digest.sourceMutationIds).toEqual([uuid(3), uuid(2), uuid(1)])
  })

  it('groups urgent, event and topic signals from post text', () => {
    const posts = [
      post(5, {
        title: 'Server maintenance tonight',
        content: 'Emergency maintenance begins at 22:00.',
      }),
      post(4, { title: 'Retro computing club meetup', content: 'Bring a machine.' }),
      post(3, { title: 'Open mic at the student union', content: 'Sign-up at 18:00.' }),
      post(2, {
        title: 'Library extends weekend hours',
        content: 'The library closes later through exams.',
        tags: ['library', 'campus'],
      }),
      post(1, {
        title: 'Best coffee near campus',
        content: 'The corner place is fine.',
        tags: ['campus', 'coffee'],
      }),
    ]

    const result = buildLocalDigest(posts, GENERATED_AT)

    expect(result.digest.priority).toBe('high')
    expect(result.digest.important).toEqual(['Server maintenance tonight'])
    expect(result.digest.events).toContain('Retro computing club meetup')
    expect(result.digest.events).toContain('Open mic at the student union')
    expect(result.digest.events.length).toBeGreaterThan(1)
    expect(result.digest.topics.slice(0, 3)).toEqual(['library', 'campus', 'coffee'])
    expect(result.sources[0]).toEqual({
      mutationId: uuid(5),
      title: 'Server maintenance tonight',
    })
  })

  it('reports medium priority for event-only activity', () => {
    const result = buildLocalDigest([post(1, { title: 'Retro meetup' })], GENERATED_AT)
    expect(result.digest.priority).toBe('medium')
    expect(result.digest.important).toEqual([])
    expect(result.digest.events).toEqual(['Retro meetup'])
  })

  it('reports low priority and honest empty sections without keyword signals', () => {
    const result = buildLocalDigest(
      [post(1, { title: 'Favourite terminal font', content: 'I like a slashed zero.' })],
      GENERATED_AT,
    )

    expect(result.digest.priority).toBe('low')
    expect(result.digest.important).toEqual([])
    expect(result.digest.events).toEqual([])
    expect(result.digest.topics).toEqual([])
  })

  it('keeps every section empty for empty input', () => {
    const result = buildLocalDigest([], GENERATED_AT)

    expect(result.digest).toEqual({
      important: [],
      events: [],
      topics: [],
      priority: 'low',
      sourceMutationIds: [],
    })
    expect(result.sources).toEqual([])
    expect(result.mode).toBe('local-fallback')
    expect(result.generatedAt).toBe(GENERATED_AT)
  })

  it('keeps plurality but caps events and important items at five', () => {
    const events = Array.from({ length: 7 }, (_, index) => post(index + 1, {
      title: `Event ${index + 1}`,
    }))
    const urgent = Array.from({ length: 7 }, (_, index) => post(index + 11, {
      title: `Urgent notice ${index + 1}`,
    }))

    const result = buildLocalDigest([...events, ...urgent], GENERATED_AT)

    expect(result.digest.events).toEqual(['Event 7', 'Event 6', 'Event 5', 'Event 4', 'Event 3'])
    expect(result.digest.important).toEqual([
      'Urgent notice 7',
      'Urgent notice 6',
      'Urgent notice 5',
      'Urgent notice 4',
      'Urgent notice 3',
    ])
  })

  it('caps sources at twenty and omits invalid identifiers or empty titles', () => {
    const posts = Array.from({ length: 25 }, (_, index) => post(index + 1))
    posts.push(post(90, { mutationId: 'not-a-uuid', title: 'Ghost source' }))
    posts.push(post(91, { title: '   ' }))

    const result = buildLocalDigest(posts, GENERATED_AT)

    expect(result.sources).toHaveLength(20)
    expect(result.sources[0]?.title).toBe('Note 25')
    expect(result.sources.at(-1)?.title).toBe('Note 6')
    expect(new Set(result.digest.sourceMutationIds).size).toBe(20)
    expect(result.digest.sourceMutationIds).not.toContain('not-a-uuid')

    const inputIds = new Set(posts.map((item) => item.mutationId))
    for (const id of result.digest.sourceMutationIds) {
      expect(inputIds.has(id)).toBe(true)
    }
  })

  it('derives each source title from the actual post text', () => {
    const result = buildLocalDigest(
      [post(1, { title: '  Padded\n\ttitle  ' })],
      GENERATED_AT,
    )

    expect(result.sources).toEqual([{ mutationId: uuid(1), title: 'Padded title' }])
  })

  it('caps topics at eight and each topic at sixty characters', () => {
    const tags = Array.from({ length: 10 }, (_, index) => `${index}${'x'.repeat(70)}`)
    const result = buildLocalDigest([post(1, { tags })], GENERATED_AT)

    expect(result.digest.topics).toHaveLength(8)
    for (const topic of result.digest.topics) {
      expect(topic.length).toBeLessThanOrEqual(60)
    }
  })
})

describe('sanitizeDigestText', () => {
  it('never splits a surrogate pair at the bound', () => {
    const text = sanitizeDigestText('😀'.repeat(150), 200)
    expect(text.length).toBe(200)
    expect(LONE_SURROGATE.test(text)).toBe(false)

    const odd = sanitizeDigestText('😀'.repeat(150), 199)
    expect(odd.length).toBe(198)
    expect(LONE_SURROGATE.test(odd)).toBe(false)
  })

  it('replaces unpaired surrogates instead of emitting them', () => {
    const text = sanitizeDigestText('a\uD800b', 10)
    expect(text).toBe('a\uFFFDb')
    expect(LONE_SURROGATE.test(text)).toBe(false)
  })

  it('flattens whitespace and trims boundaries', () => {
    expect(sanitizeDigestText('  a\n\tb  ', 10)).toBe('a b')
    expect(sanitizeDigestText('   ', 10)).toBe('')
  })

  it('keeps truncated important items inside the 200-character bound', () => {
    const result = buildLocalDigest(
      [post(1, { title: `Urgent: ${'😀'.repeat(150)}` })],
      GENERATED_AT,
    )

    expect(result.digest.important).toHaveLength(1)
    const item = result.digest.important[0]!
    expect(item.length).toBeLessThanOrEqual(200)
    expect(LONE_SURROGATE.test(item)).toBe(false)
  })
})
