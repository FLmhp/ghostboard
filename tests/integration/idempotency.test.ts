import { randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { loadEnv } from 'vite'
import { beforeAll, describe, expect, it } from 'vitest'

/**
 * Live idempotency evidence for the hosted `sync_post` RPC.
 *
 * This suite intentionally fails (never skips) when the Supabase project is not
 * configured: idempotency is only proven against the real primary key, the real
 * RLS/privilege setup and the real RPC. Credentials come from `.env.local`
 * (gitignored) or the process environment and are never printed.
 */

const LIVE_TIMEOUT_MS = 120_000
const SESSION_TIMEOUT_MS = 60_000
const GENERAL_BOARD_ID = '00000000-0000-4000-8000-000000000004'

const PUBLIC_POST_FIELDS = [
  'mutation_id',
  'board_id',
  'author_label',
  'title',
  'content',
  'tags',
  'client_created_at',
  'server_created_at',
] as const

interface PublicPostRow {
  mutation_id: string
  board_id: string
  author_label: string
  title: string
  content: string
  tags: string[]
  client_created_at: string
  server_created_at: string
}

interface SyncRequest {
  p_mutation_id: string
  p_board_id: string
  p_title: string
  p_content: string
  p_tags: string[]
  p_client_created_at: string
  p_author_label: string
}

interface LiveConfig {
  url: string
  anonKey: string
}

function readViteEnvFile(): Record<string, string> {
  try {
    return loadEnv('test', process.cwd(), 'VITE_')
  } catch {
    return {}
  }
}

function readLiveConfig(): LiveConfig {
  const fileEnv = readViteEnvFile()
  const compiledEnv = import.meta.env as Record<string, string | undefined>

  const read = (key: string): string | undefined => {
    for (const candidate of [process.env[key], compiledEnv[key], fileEnv[key]]) {
      if (typeof candidate === 'string' && candidate.trim() !== '') {
        return candidate.trim()
      }
    }
    return undefined
  }

  const url = read('VITE_SUPABASE_URL')
  const anonKey = read('VITE_SUPABASE_ANON_KEY')

  if (!url || !anonKey) {
    throw new Error(
      [
        'Live Supabase integration test cannot run:',
        'VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are not set.',
        'Put both in .env.local (gitignored) or export them, then re-run `npm run test:integration`.',
        'This suite fails instead of skipping, because idempotency must be proven against the real RPC.',
      ].join(' '),
    )
  }

  return { url, anonKey }
}

const { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY } = readLiveConfig()

const CLIENT_OPTIONS = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
} as const

const syncClient: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, CLIENT_OPTIONS)

let sessionPromise: Promise<void> | undefined

function ensureAnonymousSession(): Promise<void> {
  sessionPromise ??= (async () => {
    const existing = await syncClient.auth.getSession()
    if (existing.error) {
      throw new Error(`reading the anonymous session failed: ${existing.error.message}`)
    }
    if (existing.data.session) {
      return
    }

    const { data, error } = await syncClient.auth.signInAnonymously()
    if (error) {
      throw new Error(`anonymous sign-in failed: ${error.message}`)
    }
    if (!data.session) {
      throw new Error('anonymous sign-in returned no session')
    }
  })()

  return sessionPromise
}

function toPublicPostRow(data: unknown): PublicPostRow {
  const candidate = Array.isArray(data) ? data[0] : data
  if (candidate === null || typeof candidate !== 'object') {
    throw new Error(`sync_post returned no acknowledged row (received: ${JSON.stringify(data)})`)
  }
  return candidate as PublicPostRow
}

async function callSyncPost(request: SyncRequest): Promise<PublicPostRow> {
  const { data, error } = await syncClient.rpc('sync_post', request)
  if (error) {
    throw new Error(`sync_post rejected the request (${error.code ?? 'no-code'}): ${error.message}`)
  }
  return toPublicPostRow(data)
}

async function expectSyncRejection(request: SyncRequest) {
  const { data, error } = await syncClient.rpc('sync_post', request)
  if (!error) {
    throw new Error(`expected sync_post to reject the request but it returned ${JSON.stringify(data)}`)
  }
  return error
}

async function countStoredRows(mutationId: string): Promise<number> {
  const { data, count, error } = await syncClient
    .from('posts')
    .select('mutation_id', { count: 'exact' })
    .eq('mutation_id', mutationId)

  if (error) {
    throw new Error(`counting acknowledged rows failed (${error.code ?? 'no-code'}): ${error.message}`)
  }
  if (typeof count !== 'number') {
    throw new Error('the exact row count was not returned')
  }

  const rows = (data ?? []) as Array<{ mutation_id: string }>
  expect(rows).toHaveLength(count)
  return count
}

async function submitFive(request: SyncRequest): Promise<PublicPostRow[]> {
  const acknowledgements: PublicPostRow[] = []
  for (let attempt = 0; attempt < 5; attempt += 1) {
    acknowledgements.push(await callSyncPost(request))
  }
  return acknowledgements
}

function expectSameAcknowledgement(rows: PublicPostRow[], expected: PublicPostRow): void {
  expect(rows.length).toBeGreaterThan(0)
  for (const row of rows) {
    expect(row).toEqual(expected)
  }
}

function baseRequest(): SyncRequest {
  return {
    p_mutation_id: randomUUID(),
    p_board_id: GENERAL_BOARD_ID,
    p_title: 'Idempotent sync integration probe',
    p_content: 'The same mutation id must always acknowledge the same stored row.',
    p_tags: ['integration', 'idempotency'],
    p_client_created_at: new Date().toISOString(),
    p_author_label: 'GUEST',
  }
}

describe('hosted sync_post idempotency', () => {
  beforeAll(async () => {
    await ensureAnonymousSession()
  }, SESSION_TIMEOUT_MS)

  it(
    'acknowledges five identical submissions twice with exactly one stored row',
    async () => {
      const request = baseRequest()
      const mutationId = request.p_mutation_id

      const firstBatch = await submitFive(request)
      const firstAck = firstBatch[0]!
      expectSameAcknowledgement(firstBatch, firstAck)

      expect(Object.keys(firstAck).sort()).toEqual([...PUBLIC_POST_FIELDS].sort())
      expect(firstAck.mutation_id).toBe(mutationId)
      expect(firstAck.board_id).toBe(GENERAL_BOARD_ID)
      expect(firstAck.author_label).toBe('GUEST')
      expect(firstAck.title).toBe(request.p_title)
      expect(firstAck.content).toBe(request.p_content)
      expect(firstAck.tags).toEqual(request.p_tags)
      expect(Date.parse(firstAck.client_created_at)).toBe(Date.parse(request.p_client_created_at))
      expect(Number.isFinite(Date.parse(firstAck.server_created_at))).toBe(true)
      expect(await countStoredRows(mutationId)).toBe(1)

      const secondBatch = await submitFive(request)
      expectSameAcknowledgement(secondBatch, firstAck)
      expect(await countStoredRows(mutationId)).toBe(1)

      const conflict = await expectSyncRejection({
        ...request,
        p_title: `${request.p_title} (different payload)`,
      })
      expect(conflict.code).toBe('22023')
      expect(await countStoredRows(mutationId)).toBe(1)
    },
    LIVE_TIMEOUT_MS,
  )

  it(
    'keeps one row when two identical submissions race',
    async () => {
      const request = baseRequest()
      const [first, second] = await Promise.all([callSyncPost(request), callSyncPost(request)])

      expect(first).toEqual(second)
      expect(first.mutation_id).toBe(request.p_mutation_id)
      expect(await countStoredRows(request.p_mutation_id)).toBe(1)
    },
    LIVE_TIMEOUT_MS,
  )

  it(
    'rejects another owner reusing the same mutation id',
    async () => {
      const request = baseRequest()
      const firstAck = await callSyncPost(request)

      const otherClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, CLIENT_OPTIONS)
      const { data, error } = await otherClient.auth.signInAnonymously()
      if (error) {
        throw new Error(`anonymous sign-in for the second owner failed: ${error.message}`)
      }
      if (!data.session) {
        throw new Error('anonymous sign-in for the second owner returned no session')
      }

      const { error: rejection } = await otherClient.rpc('sync_post', request)
      expect(rejection?.code).toBe('22023')
      expect(await countStoredRows(request.p_mutation_id)).toBe(1)
      expect(firstAck.author_label).toBe('GUEST')
    },
    LIVE_TIMEOUT_MS,
  )

  it(
    'validates trimming, Unicode lengths, tag bounds and client timestamps',
    async () => {
      const request = baseRequest()
      const astralTitle = '🚀'.repeat(100)
      const accepted = await callSyncPost({
        ...request,
        p_title: `\u00A0\u3000${astralTitle}\uFEFF`,
        p_content: `\u2028 hello \u2003`,
      })

      expect(accepted.title).toBe(astralTitle)
      expect(Array.from(accepted.title)).toHaveLength(100)
      expect(accepted.content).toBe('hello')

      const tooLong = await expectSyncRejection({
        ...request,
        p_mutation_id: randomUUID(),
        p_title: '🚀'.repeat(101),
      })
      expect(tooLong.code).toBe('22023')

      const tooManyTags = await expectSyncRejection({
        ...request,
        p_mutation_id: randomUUID(),
        p_tags: ['a', 'b', 'c', 'd', 'e', 'f'],
      })
      expect(tooManyTags.code).toBe('22023')

      const outOfRange = await expectSyncRejection({
        ...request,
        p_mutation_id: randomUUID(),
        p_client_created_at: '280000-01-01T00:00:00Z',
      })
      expect(outOfRange.code).toBe('22023')
    },
    LIVE_TIMEOUT_MS,
  )

  it(
    'refuses unauthenticated RPC calls and direct post writes',
    async () => {
      const unauthenticated = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, CLIENT_OPTIONS)

      const claim = await unauthenticated.rpc('claim_digest_slot')
      expect(claim.error).not.toBeNull()
      expect(['28000', '42501']).toContain(claim.error?.code)

      const directInsert = await unauthenticated.from('posts').insert({
        mutation_id: randomUUID(),
        board_id: GENERAL_BOARD_ID,
        author_id: randomUUID(),
        title: 'direct write attempt',
        content: 'direct writes must be denied',
        client_created_at: new Date().toISOString(),
      })
      expect(directInsert.error).not.toBeNull()
      expect(directInsert.error?.code).toBe('42501')

      const authorColumn = await syncClient.from('posts').select('author_id').limit(1)
      expect(authorColumn.error).not.toBeNull()
      expect(authorColumn.error?.code).toBe('42501')
    },
    LIVE_TIMEOUT_MS,
  )
})
