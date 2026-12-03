import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'

import {
  createSupabaseSyncTransport,
  decodePullResponse,
  decodePushAcknowledgement,
  decodeServerRow,
  mapPostgresError,
  mapTransportException,
  PULL_LIMIT,
  SYNC_ERROR_CODES,
  toSyncRpcParams,
} from '../../src/services/supabase-sync-transport'
import type { Post } from '../../src/types/post'

const BOARD_ID = '00000000-0000-4000-8000-000000000001'
const MUTATION_ID = '11111111-1111-4111-8111-111111111111'

function localPost(overrides: Partial<Post> = {}): Post {
  return {
    mutationId: MUTATION_ID,
    boardId: BOARD_ID,
    authorLabel: 'GUEST',
    title: 'Offline thread',
    content: 'Written while the network was gone.',
    tags: [],
    clientCreatedAt: '2026-12-04T03:15:00.000Z',
    syncStatus: 'pending',
    origin: 'local-demo',
    ...overrides,
  }
}

function serverRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    mutation_id: MUTATION_ID,
    board_id: BOARD_ID,
    author_label: 'GUEST',
    title: 'Offline thread',
    content: 'Written while the network was gone.',
    tags: [],
    client_created_at: '2026-12-04T03:15:00+00:00',
    server_created_at: '2026-12-04T03:15:01+00:00',
    ...overrides,
  }
}

describe('toSyncRpcParams', () => {
  it('sends exactly the documented RPC parameter names and values', () => {
    const post = localPost({ tags: ['offline', 'pwa'] })
    const params = toSyncRpcParams(post)

    expect(Object.keys(params).sort()).toEqual([
      'p_author_label',
      'p_board_id',
      'p_client_created_at',
      'p_content',
      'p_mutation_id',
      'p_tags',
      'p_title',
    ])
    expect(params).toEqual({
      p_mutation_id: MUTATION_ID,
      p_board_id: BOARD_ID,
      p_title: 'Offline thread',
      p_content: 'Written while the network was gone.',
      p_tags: ['offline', 'pwa'],
      p_client_created_at: '2026-12-04T03:15:00.000Z',
      p_author_label: 'GUEST',
    })
    expect(params.p_tags).not.toBe(post.tags)
  })
})

describe('decodeServerRow', () => {
  it('normalizes a timestamptz offset to canonical ISO without inventing fields', () => {
    expect(decodeServerRow(serverRow())).toEqual({
      mutationId: MUTATION_ID,
      boardId: BOARD_ID,
      authorLabel: 'GUEST',
      title: 'Offline thread',
      content: 'Written while the network was gone.',
      tags: [],
      clientCreatedAt: '2026-12-04T03:15:00.000Z',
    })
  })

  const INVALID_ROWS: Array<[string, Record<string, unknown>]> = [
    ['a non-UUID mutation id', { mutation_id: 'not-a-uuid' }],
    ['a non-UUID board id', { board_id: 'not-a-uuid' }],
    ['a missing tags array', { tags: undefined }],
    ['a non-string tag', { tags: [1] }],
    ['too many tags', { tags: ['a', 'b', 'c', 'd', 'e', 'f'] }],
    ['an unparsable timestamp', { client_created_at: 'not-a-date' }],
    ['a blank title', { title: '   ' }],
    ['an empty author label', { author_label: '   ' }],
    ['content beyond the documented limit', { content: 'x'.repeat(2_001) }],
  ]

  it.each(INVALID_ROWS)('rejects %s', (_label, override) => {
    expect(decodeServerRow(serverRow(override))).toBeNull()
  })

  it('rejects a non-object row', () => {
    expect(decodeServerRow(null)).toBeNull()
    expect(decodeServerRow('row')).toBeNull()
    expect(decodeServerRow([])).toBeNull()
  })
})

describe('decodePushAcknowledgement', () => {
  it('accepts the exact requested mutation and returns a synced remote copy', () => {
    const result = decodePushAcknowledgement(serverRow(), localPost())

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.value).toMatchObject({
      mutationId: MUTATION_ID,
      boardId: BOARD_ID,
      syncStatus: 'synced',
      origin: 'remote',
      clientCreatedAt: '2026-12-04T03:15:00.000Z',
    })
  })

  const MISMATCHES: Array<[string, Record<string, unknown>]> = [
    ['mutation id', { mutation_id: crypto.randomUUID() }],
    ['board id', { board_id: crypto.randomUUID() }],
    ['title', { title: 'A different title' }],
    ['content', { content: 'Different content.' }],
    ['author label', { author_label: 'ADMIN' }],
    ['client timestamp', { client_created_at: '2026-12-04T03:15:00.001Z' }],
  ]

  it.each(MISMATCHES)('refuses a %s mismatch', (_label, override) => {
    const result = decodePushAcknowledgement(serverRow(override), localPost())

    expect(result.ok).toBe(false)
    if (result.ok) {
      return
    }
    expect(result.error.kind).toBe('unavailable')
    expect(result.error.message).toContain('different post')
  })

  it('refuses a tag mismatch', () => {
    const result = decodePushAcknowledgement(serverRow({ tags: ['unexpected'] }), localPost())
    expect(result.ok).toBe(false)
  })

  it('refuses an invalid acknowledgement without retiring the mutation', () => {
    const result = decodePushAcknowledgement(serverRow({ mutation_id: 'bad' }), localPost())

    expect(result.ok).toBe(false)
    if (result.ok) {
      return
    }
    expect(result.error.kind).toBe('unavailable')
    expect(result.error.message).toContain('invalid post')
  })
})

describe('decodePullResponse', () => {
  it('rejects a non-array payload', () => {
    const result = decodePullResponse({ posts: [] })
    expect(result.ok).toBe(false)
  })

  it('rejects an array containing one malformed row', () => {
    const result = decodePullResponse([serverRow(), serverRow({ mutation_id: 'bad' })])
    expect(result.ok).toBe(false)
    if (result.ok) {
      return
    }
    expect(result.error.kind).toBe('unavailable')
  })

  it('maps valid rows to remote synced posts and bounds the list', () => {
    const rows = Array.from({ length: PULL_LIMIT + 5 }, () => serverRow({
      mutation_id: crypto.randomUUID(),
    }))
    const result = decodePullResponse(rows)

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.value).toHaveLength(PULL_LIMIT)
    expect(result.value[0]).toMatchObject({ origin: 'remote', syncStatus: 'synced' })
  })
})

describe('error mapping', () => {
  it('maps the three RPC error codes to application kinds', () => {
    expect(mapPostgresError({ code: SYNC_ERROR_CODES.authenticationRequired }).kind)
      .toBe('unavailable')
    expect(mapPostgresError({ code: SYNC_ERROR_CODES.invalidPayload }).kind)
      .toBe('validation')
    expect(mapPostgresError({ code: SYNC_ERROR_CODES.boardMissing }).kind)
      .toBe('not-found')
  })

  it('never leaks an unknown Postgres message to the UI', () => {
    const error = mapPostgresError({
      code: 'XX000',
      message: 'duplicate key value violates unique constraint posts_pkey',
    })

    expect(error.kind).toBe('unavailable')
    expect(error.message).not.toContain('duplicate key')
    expect(error.message).not.toContain('posts_pkey')
  })

  it('maps a timeout and a network failure to honest unavailable errors', () => {
    expect(mapTransportException({ name: 'TimeoutError', message: 'signal timed out' }).message)
      .toContain('did not respond')
    expect(mapTransportException(new TypeError('Failed to fetch')).message)
      .toContain('Could not reach')
  })

  it('treats a wrapped fetch failure as unreachable rather than a SQL refusal', () => {
    expect(mapPostgresError({ message: 'TypeError: fetch failed' }).message)
      .toContain('Could not reach')
  })
})

describe('createSupabaseSyncTransport', () => {
  const session = {
    access_token: 'access-token',
    expires_at: Math.floor(Date.now() / 1_000) + 3_600,
  }

  it('adapts a one-element PostgREST array into a single acknowledgement', async () => {
    const calls: string[] = []
    // Test double for the SDK boundary; only these three auth reads and rpc are used.
    const client = {
      auth: {
        getSession: async () => ({ data: { session }, error: null }),
        refreshSession: async () => ({ data: { session: null }, error: null }),
        signInAnonymously: async () => ({ data: { session: null }, error: null }),
      },
      rpc: async (fn: string) => {
        calls.push(fn)
        return { data: [serverRow()], error: null }
      },
    } as unknown as SupabaseClient

    const result = await createSupabaseSyncTransport(client).pushPost(localPost())

    expect(result.ok).toBe(true)
    expect(calls).toEqual(['sync_post'])
  })

  it('shares one anonymous sign-in across concurrent pushes', async () => {
    let signInCalls = 0
    const gate = Promise.withResolvers<void>()
    const client = {
      auth: {
        getSession: async () => ({ data: { session: null }, error: null }),
        refreshSession: async () => ({ data: { session: null }, error: null }),
        signInAnonymously: async () => {
          signInCalls += 1
          await gate.promise
          return { data: { session }, error: null }
        },
      },
      rpc: async () => ({ data: serverRow(), error: null }),
    } as unknown as SupabaseClient

    const transport = createSupabaseSyncTransport(client)
    const first = transport.pushPost(localPost())
    const second = transport.pushPost(localPost())
    gate.resolve()

    const [firstResult, secondResult] = await Promise.all([first, second])

    expect(signInCalls).toBe(1)
    expect(firstResult.ok).toBe(true)
    expect(secondResult.ok).toBe(true)
  })

  it('returns a typed unavailable error when no client is configured', async () => {
    const transport = createSupabaseSyncTransport(null)
    const pushed = await transport.pushPost(localPost())
    const pulled = await transport.pullPosts()

    expect(pushed.ok).toBe(false)
    expect(pulled.ok).toBe(false)
    if (pushed.ok || pulled.ok) {
      return
    }
    expect(pushed.error.kind).toBe('unavailable')
    expect(pushed.error.message).toContain('not configured')
    expect(pulled.error).toEqual(pushed.error)
  })
})
