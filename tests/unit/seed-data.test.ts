import { describe, expect, it } from 'vitest'

import { seedBoards, seedPosts } from '../../src/db/repositories/seed-data'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('seed boards', () => {
  it('defines the five fixed boards in order', () => {
    expect(seedBoards.map((board) => board.slug)).toEqual([
      'announcements',
      'campus',
      'events',
      'general',
      'help',
    ])
    expect(seedBoards.map((board) => board.name)).toEqual([
      'Announcements',
      'Campus',
      'Events',
      'General',
      'Help',
    ])
  })

  it('uses the fixed board ids', () => {
    const idsBySlug = Object.fromEntries(seedBoards.map((board) => [board.slug, board.id]))
    expect(idsBySlug).toEqual({
      announcements: '00000000-0000-4000-8000-000000000001',
      campus: '00000000-0000-4000-8000-000000000002',
      events: '00000000-0000-4000-8000-000000000003',
      general: '00000000-0000-4000-8000-000000000004',
      help: '00000000-0000-4000-8000-000000000005',
    })
  })

  it('uses version-4 UUIDs, unique ids and unique slugs', () => {
    for (const board of seedBoards) {
      expect(board.id).toMatch(UUID_V4)
      expect(board.description.length).toBeGreaterThan(0)
    }
    expect(new Set(seedBoards.map((board) => board.id)).size).toBe(seedBoards.length)
    expect(new Set(seedBoards.map((board) => board.slug)).size).toBe(seedBoards.length)
  })
})

describe('seed posts', () => {
  it('holds 15 to 25 posts with unique mutation ids', () => {
    expect(seedPosts.length).toBeGreaterThanOrEqual(15)
    expect(seedPosts.length).toBeLessThanOrEqual(25)
    expect(new Set(seedPosts.map((post) => post.mutationId)).size).toBe(seedPosts.length)
    for (const post of seedPosts) {
      expect(post.mutationId).toMatch(UUID_V4)
    }
  })

  it('marks every post as a mock seed with no sync backend and canonical timestamps', () => {
    for (const post of seedPosts) {
      expect(post.origin).toBe('mock-seed')
      expect(post.syncStatus).toBeNull()
      expect(new Date(post.clientCreatedAt).toISOString()).toBe(post.clientCreatedAt)
    }
  })

  it('includes tagged and untagged posts', () => {
    expect(seedPosts.some((post) => post.tags.length >= 1)).toBe(true)
    expect(seedPosts.some((post) => post.tags.length === 0)).toBe(true)
  })

  it('seeds at least one Announcements post and leaves one other board empty', () => {
    const announcements = seedBoards.find((board) => board.slug === 'announcements')
    expect(announcements).toBeDefined()
    expect(seedPosts.some((post) => post.boardId === announcements?.id)).toBe(true)

    const emptyBoards = seedBoards.filter(
      (board) =>
        board.slug !== 'announcements' &&
        !seedPosts.some((post) => post.boardId === board.id),
    )
    expect(emptyBoards.map((board) => board.slug)).toContain('help')
  })
})
