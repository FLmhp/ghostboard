import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'

import { isPrivilegedSupabaseKey } from './supabase-key'

/**
 * Every hosted request is bounded. Supabase auth and PostgREST share the same
 * browser `fetch`, so an unreachable gateway can never leave a sync round
 * awaiting a response forever.
 */
export const SUPABASE_REQUEST_TIMEOUT_MS = 15_000
const EDGE_FUNCTION_TIMEOUT_MS = 30_000

export interface SupabaseConfiguration {
  url: string
  anonKey: string
}

export type AnonymousAuthErrorCode =
  | 'not-configured'
  | 'timeout'
  | 'network'
  | 'rate-limited'
  | 'anonymous-disabled'
  | 'rejected'

export interface AnonymousAuthError {
  code: AnonymousAuthErrorCode
  /** Display-safe: never contains server internals, tokens or SQL text. */
  message: string
  retryable: boolean
}

export type AnonymousSessionResult =
  | { ok: true; session: Session }
  | { ok: false; error: AnonymousAuthError }

const NOT_CONFIGURED: AnonymousAuthError = {
  code: 'not-configured',
  message: 'Sync is not configured on this build.',
  retryable: false,
}

function readConfiguration(): SupabaseConfiguration | null {
  const rawUrl: unknown = import.meta.env.VITE_SUPABASE_URL
  const rawKey: unknown = import.meta.env.VITE_SUPABASE_ANON_KEY
  if (typeof rawUrl !== 'string' || typeof rawKey !== 'string') {
    return null
  }

  const url = rawUrl.trim().replace(/\/+$/, '')
  const anonKey = rawKey.trim()
  if (url === '' || anonKey === '' || isPrivilegedSupabaseKey(anonKey)) {
    return null
  }

  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null
    }
  } catch {
    return null
  }

  return { url, anonKey }
}

const fetchWithTimeout: typeof fetch = (input, init) => {
  const requestUrl = input instanceof Request ? input.url : String(input)
  const deadline = new URL(requestUrl).pathname.startsWith('/functions/v1/')
    ? EDGE_FUNCTION_TIMEOUT_MS
    : SUPABASE_REQUEST_TIMEOUT_MS
  const timeout = AbortSignal.timeout(deadline)
  const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
  const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout
  return fetch(input, { ...init, signal })
}

const configuration = readConfiguration()

/** Null when the build has no public Supabase URL and anon key. */
export const supabase: SupabaseClient | null = configuration === null
  ? null
  : createClient(configuration.url, configuration.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
      global: { fetch: fetchWithTimeout },
    })

export function isSupabaseConfigured(): boolean {
  return supabase !== null
}

/**
 * For callers that have already checked `isSupabaseConfigured()`. Throws only
 * on the programming error of using sync without configuration.
 */
export function requireSupabaseClient(): SupabaseClient {
  if (supabase === null) {
    throw new Error('Supabase is not configured on this build.')
  }
  return supabase
}

function readErrorShape(error: unknown): Record<string, unknown> {
  return typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : {}
}

const TIMEOUT_ERROR: AnonymousAuthError = {
  code: 'timeout',
  message: 'Sign-in timed out. Check the connection and try again.',
  retryable: true,
}

const NETWORK_ERROR: AnonymousAuthError = {
  code: 'network',
  message: 'Could not reach the sync server. Check the connection and try again.',
  retryable: true,
}

const RATE_LIMITED_ERROR: AnonymousAuthError = {
  code: 'rate-limited',
  message: 'Too many sign-in attempts. Wait a minute and try again.',
  retryable: true,
}

const ANONYMOUS_DISABLED_ERROR: AnonymousAuthError = {
  code: 'anonymous-disabled',
  message: 'Anonymous sign-in is disabled for this project. Enable it in Supabase Auth settings.',
  retryable: false,
}

const REJECTED_ERROR: AnonymousAuthError = {
  code: 'rejected',
  message: 'Sync sign-in was refused. Try again later.',
  retryable: true,
}

export function classifyAnonymousAuthError(error: unknown): AnonymousAuthError {
  const shape = readErrorShape(error)
  const name = typeof shape.name === 'string' ? shape.name : ''
  const message = typeof shape.message === 'string' ? shape.message : ''
  const code = typeof shape.code === 'string' ? shape.code : ''
  const status = typeof shape.status === 'number' ? shape.status : undefined

  if (name === 'AbortError' || name === 'TimeoutError' || /timed out|timeout/i.test(message)) {
    return TIMEOUT_ERROR
  }
  if (status === 429 || code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit') {
    return RATE_LIMITED_ERROR
  }
  if (code === 'anonymous_provider_disabled' || /anonymous.*(disabled|not enabled)/i.test(message)) {
    return ANONYMOUS_DISABLED_ERROR
  }
  if (status === 0 || name === 'AuthRetryableFetchError' || /fetch|network/i.test(message)) {
    return NETWORK_ERROR
  }
  return REJECTED_ERROR
}

/** A session past its access-token expiry cannot authorize a request. */
function isExpiredSession(session: Session): boolean {
  return typeof session.expires_at === 'number'
    && session.expires_at * 1000 <= Date.now()
}

async function resolveAnonymousSession(client: SupabaseClient): Promise<AnonymousSessionResult> {
  try {
    const stored = await client.auth.getSession()
    let session = stored.data.session

    if (session === null && stored.error !== null) {
      // `getSession` refreshes the stored session itself. When that recovery
      // fails it has already kept the refresh token for network/timeout
      // failures, so signing in here would mint a second anonymous identity
      // and strand work queued under the original `author_id`.
      return { ok: false, error: classifyAnonymousAuthError(stored.error) }
    }

    if (session !== null && isExpiredSession(session)) {
      const refreshed = await client.auth.refreshSession({
        refresh_token: session.refresh_token,
      })
      if (refreshed.error !== null) {
        // The saved session may still be recoverable once the network or rate
        // limit clears; report the failure and let the next sync reuse it.
        return { ok: false, error: classifyAnonymousAuthError(refreshed.error) }
      }
      session = refreshed.data.session
      if (session === null) {
        return { ok: false, error: REJECTED_ERROR }
      }
    }

    if (session !== null) {
      return { ok: true, session }
    }

    const signedIn = await client.auth.signInAnonymously()
    if (signedIn.error !== null) {
      return { ok: false, error: classifyAnonymousAuthError(signedIn.error) }
    }
    if (signedIn.data.session === null) {
      return {
        ok: false,
        error: {
          code: 'rejected',
          message: 'Sync sign-in did not return a session. Try again.',
          retryable: true,
        },
      }
    }
    return { ok: true, session: signedIn.data.session }
  } catch (error) {
    return { ok: false, error: classifyAnonymousAuthError(error) }
  }
}

const sessionFlights = new WeakMap<SupabaseClient, Promise<AnonymousSessionResult>>()

/**
 * Reuses the SDK-persisted session and shares one anonymous sign-in across
 * concurrent callers. Never sends a request when a usable session exists.
 */
export function ensureAnonymousSession(
  client: SupabaseClient | null = supabase,
): Promise<AnonymousSessionResult> {
  if (client === null) {
    return Promise.resolve({ ok: false, error: NOT_CONFIGURED })
  }

  const inFlight = sessionFlights.get(client)
  if (inFlight !== undefined) {
    return inFlight
  }

  const flight = resolveAnonymousSession(client).finally(() => {
    sessionFlights.delete(client)
  })
  sessionFlights.set(client, flight)
  return flight
}
