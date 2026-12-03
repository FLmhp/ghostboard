import type { SupabaseClient } from '@supabase/supabase-js'

import type { RepositoryError, RepositoryResult } from '../db/repositories/post-repository'
import { ensureAnonymousSession, supabase } from '../lib/supabase-client'
import type { Post } from '../types/post'
import type { SyncTransport } from './sync-transport'

export const SYNC_POST_RPC = 'sync_post'
export const PULL_LIMIT = 200

/** Explicit public projection: `author_id` and any future internal columns stay server-side. */
export const PULL_COLUMNS = [
  'mutation_id',
  'board_id',
  'author_label',
  'title',
  'content',
  'tags',
  'client_created_at',
  'server_created_at',
].join(',')

/** Postgres error codes raised by the constrained write RPC. */
export const SYNC_ERROR_CODES = {
  authenticationRequired: '28000',
  invalidPayload: '22023',
  boardMissing: '23503',
} as const

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const TITLE_LIMIT = 100
const CONTENT_LIMIT = 2_000
const MAX_TAGS = 5

const NOT_CONFIGURED: RepositoryError = {
  kind: 'unavailable',
  message: 'Sync is not configured on this build.',
}

const INVALID_ACK: RepositoryError = {
  kind: 'unavailable',
  message: 'The sync server returned an invalid post. Nothing was marked as synced.',
}

const MISMATCHED_ACK: RepositoryError = {
  kind: 'unavailable',
  message: 'The sync server acknowledged a different post. Nothing was marked as synced.',
}

const INVALID_PULL: RepositoryError = {
  kind: 'unavailable',
  message: 'The sync server returned an invalid post list.',
}

const AUTH_REQUIRED: RepositoryError = {
  kind: 'unavailable',
  message: 'Sign-in is required to sync. Reconnect and try again.',
}

const INVALID_PAYLOAD: RepositoryError = {
  kind: 'validation',
  message: 'The sync server rejected this post. Check the title and content.',
}

const BOARD_MISSING: RepositoryError = {
  kind: 'not-found',
  message: 'The selected board is not available on the sync server.',
}

const SYNC_TIMEOUT: RepositoryError = {
  kind: 'unavailable',
  message: 'The sync server did not respond in time. Try again.',
}

const SYNC_UNREACHABLE: RepositoryError = {
  kind: 'unavailable',
  message: 'Could not reach the sync server. Check the connection and try again.',
}

const SYNC_REFUSED: RepositoryError = {
  kind: 'unavailable',
  message: 'The sync server could not accept this post. Try again later.',
}

export interface SyncRpcParams {
  p_mutation_id: string
  p_board_id: string
  p_title: string
  p_content: string
  p_tags: string[]
  p_client_created_at: string
  p_author_label: string
}

export interface DecodedServerPost {
  mutationId: string
  boardId: string
  authorLabel: string
  title: string
  content: string
  tags: string[]
  clientCreatedAt: string
}

function readField(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null || !(key in value)) {
    return undefined
  }
  return (value as Record<string, unknown>)[key]
}

function readString(value: unknown, key: string): string | null {
  const field = readField(value, key)
  return typeof field === 'string' ? field : null
}

function canonicalIso(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const milliseconds = Date.parse(value)
  return Number.isFinite(milliseconds) ? new Date(milliseconds).toISOString() : null
}

export function toSyncRpcParams(post: Post): SyncRpcParams {
  return {
    p_mutation_id: post.mutationId,
    p_board_id: post.boardId,
    p_title: post.title,
    p_content: post.content,
    p_tags: [...post.tags],
    p_client_created_at: post.clientCreatedAt,
    p_author_label: post.authorLabel,
  }
}

/**
 * Decodes one PostgREST row into canonical fields. Returns null for anything
 * the client cannot prove is a public, well-formed post; the caller rejects the
 * whole response rather than inventing a post.
 */
export function decodeServerRow(row: unknown): DecodedServerPost | null {
  const mutationId = readString(row, 'mutation_id')
  const boardId = readString(row, 'board_id')
  const authorLabel = readString(row, 'author_label')
  const title = readString(row, 'title')
  const content = readString(row, 'content')
  const clientCreatedAt = canonicalIso(readField(row, 'client_created_at'))

  if (
    mutationId === null
    || !UUID_PATTERN.test(mutationId)
    || boardId === null
    || !UUID_PATTERN.test(boardId)
    || authorLabel === null
    || authorLabel.trim() === ''
    || title === null
    || content === null
    || clientCreatedAt === null
  ) {
    return null
  }

  const titleLength = Array.from(title.trim()).length
  const contentLength = Array.from(content.trim()).length
  if (titleLength < 1 || titleLength > TITLE_LIMIT
    || contentLength < 1 || contentLength > CONTENT_LIMIT) {
    return null
  }

  const rawTags = readField(row, 'tags')
  if (!Array.isArray(rawTags) || rawTags.length > MAX_TAGS) {
    return null
  }
  const tags: string[] = []
  for (const tag of rawTags) {
    if (typeof tag !== 'string' || tag.trim() === '') {
      return null
    }
    tags.push(tag)
  }

  return { mutationId, boardId, authorLabel, title, content, tags, clientCreatedAt }
}

function toSyncedPost(decoded: DecodedServerPost): Post {
  return {
    ...decoded,
    syncStatus: 'synced',
    origin: 'remote',
  }
}

/**
 * A push is acknowledged only when the server row is valid and describes the
 * exact local mutation that was sent. A conflicting payload must not retire an
 * outbox entry for different content.
 */
export function decodePushAcknowledgement(
  row: unknown,
  requested: Post,
): RepositoryResult<Post> {
  const decoded = decodeServerRow(row)
  if (decoded === null) {
    return { ok: false, error: INVALID_ACK }
  }

  const tagsMatch = requested.tags.length === decoded.tags.length
    && requested.tags.every((tag, index) => tag === decoded.tags[index])
  const matches = decoded.mutationId === requested.mutationId
    && decoded.boardId === requested.boardId
    && decoded.authorLabel.trim() === requested.authorLabel.trim()
    && decoded.title.trim() === requested.title.trim()
    && decoded.content.trim() === requested.content.trim()
    && tagsMatch
    && Date.parse(decoded.clientCreatedAt) === Date.parse(requested.clientCreatedAt)

  if (!matches) {
    return { ok: false, error: MISMATCHED_ACK }
  }

  return { ok: true, value: toSyncedPost(decoded) }
}

/** Decodes a bounded pull response. One malformed row rejects the whole pull. */
export function decodePullResponse(rows: unknown): RepositoryResult<Post[]> {
  if (!Array.isArray(rows)) {
    return { ok: false, error: INVALID_PULL }
  }

  const posts: Post[] = []
  for (const row of rows.slice(0, PULL_LIMIT)) {
    const decoded = decodeServerRow(row)
    if (decoded === null) {
      return { ok: false, error: INVALID_PULL }
    }
    posts.push(toSyncedPost(decoded))
  }
  return { ok: true, value: posts }
}

export function mapPostgresError(error: unknown): RepositoryError {
  const code = readString(error, 'code')
  switch (code) {
    case SYNC_ERROR_CODES.authenticationRequired:
      return AUTH_REQUIRED
    case SYNC_ERROR_CODES.invalidPayload:
      return INVALID_PAYLOAD
    case SYNC_ERROR_CODES.boardMissing:
      return BOARD_MISSING
    default:
      break
  }

  const name = readString(error, 'name')
  const message = readString(error, 'message') ?? ''
  if (name === 'AbortError' || name === 'TimeoutError' || /timeout|timed out/i.test(message)) {
    return SYNC_TIMEOUT
  }
  if (/fetch|network/i.test(message)) {
    return SYNC_UNREACHABLE
  }
  return SYNC_REFUSED
}

export function mapTransportException(error: unknown): RepositoryError {
  const name = readString(error, 'name')
  const message = readString(error, 'message') ?? ''
  return name === 'AbortError' || name === 'TimeoutError' || /timeout|timed out/i.test(message)
    ? SYNC_TIMEOUT
    : SYNC_UNREACHABLE
}

export function createSupabaseSyncTransport(
  client: SupabaseClient | null = supabase,
): SyncTransport {
  if (client === null) {
    return {
      pushPost: async () => ({ ok: false, error: NOT_CONFIGURED }),
      pullPosts: async () => ({ ok: false, error: NOT_CONFIGURED }),
    }
  }

  return {
    async pushPost(post: Post): Promise<RepositoryResult<Post>> {
      const session = await ensureAnonymousSession(client)
      if (!session.ok) {
        return { ok: false, error: { kind: 'unavailable', message: session.error.message } }
      }

      try {
        const { data, error } = await client.rpc(SYNC_POST_RPC, toSyncRpcParams(post))
        if (error !== null) {
          return { ok: false, error: mapPostgresError(error) }
        }
        // PostgREST returns a single JSON object for a composite result, but
        // older gateways wrap it in a one-element array.
        const row = Array.isArray(data) ? data[0] : data
        return decodePushAcknowledgement(row, post)
      } catch (caught) {
        return { ok: false, error: mapTransportException(caught) }
      }
    },

    async pullPosts(): Promise<RepositoryResult<Post[]>> {
      const session = await ensureAnonymousSession(client)
      if (!session.ok) {
        return { ok: false, error: { kind: 'unavailable', message: session.error.message } }
      }

      try {
        const { data, error } = await client
          .from('posts')
          .select(PULL_COLUMNS)
          .order('server_created_at', { ascending: false })
          .order('mutation_id', { ascending: false })
          .limit(PULL_LIMIT)
        if (error !== null) {
          return { ok: false, error: mapPostgresError(error) }
        }
        return decodePullResponse(data)
      } catch (caught) {
        return { ok: false, error: mapTransportException(caught) }
      }
    },
  }
}
