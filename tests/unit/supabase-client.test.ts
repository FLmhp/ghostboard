import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'

import { ensureAnonymousSession } from '../../src/lib/supabase-client'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222'

const RETRYABLE_NETWORK_ERROR = {
  name: 'AuthRetryableFetchError',
  message: 'Failed to fetch',
  status: 0,
}

function session(userId: string, expiresAtSeconds: number): Session {
  return {
    access_token: `access-${userId}`,
    refresh_token: `refresh-${userId}`,
    expires_at: expiresAtSeconds,
    user: { id: userId },
  } as unknown as Session
}

function secondsFromNow(offsetMs: number): number {
  return Math.floor((Date.now() + offsetMs) / 1_000)
}

function clientWithAuth(auth: Record<string, unknown>): SupabaseClient {
  return { auth } as unknown as SupabaseClient
}

describe('ensureAnonymousSession identity preservation', () => {
  it('reports a getSession recovery failure without signing in, then reuses the saved user', async () => {
    const saved = session(USER_ID, secondsFromNow(3_600_000))
    const getSession = vi.fn()
      .mockResolvedValueOnce({ data: { session: null }, error: RETRYABLE_NETWORK_ERROR })
      .mockResolvedValueOnce({ data: { session: saved }, error: null })
    const refreshSession = vi.fn()
    const signInAnonymously = vi.fn().mockResolvedValue({
      data: { session: session(OTHER_USER_ID, secondsFromNow(3_600_000)), user: null },
      error: null,
    })
    const client = clientWithAuth({ getSession, refreshSession, signInAnonymously })

    const failed = await ensureAnonymousSession(client)

    expect(failed.ok).toBe(false)
    if (!failed.ok) {
      expect(failed.error.code).toBe('network')
      expect(failed.error.retryable).toBe(true)
    }
    expect(signInAnonymously).not.toHaveBeenCalled()
    expect(refreshSession).not.toHaveBeenCalled()

    const retried = await ensureAnonymousSession(client)

    expect(retried).toEqual({ ok: true, session: saved })
    expect(retried.ok && retried.session.user.id).toBe(USER_ID)
    expect(signInAnonymously).not.toHaveBeenCalled()
  })

  it.each([
    ['rate limiting', { status: 429, message: 'Too many requests' }, 'rate-limited'],
    ['a timeout', { name: 'TimeoutError', message: 'signal timed out' }, 'timeout'],
    ['a rejection', { status: 500, message: 'Internal server error' }, 'rejected'],
  ])('does not sign in after %s reported by getSession', async (_label, error, code) => {
    const signInAnonymously = vi.fn()
    const client = clientWithAuth({
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error }),
      refreshSession: vi.fn(),
      signInAnonymously,
    })

    const result = await ensureAnonymousSession(client)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe(code)
    }
    expect(signInAnonymously).not.toHaveBeenCalled()
  })

  it('keeps the existing identity when refreshing an expired session fails transiently', async () => {
    const expired = session(USER_ID, secondsFromNow(-60_000))
    const renewed = session(USER_ID, secondsFromNow(3_600_000))
    const getSession = vi.fn().mockResolvedValue({ data: { session: expired }, error: null })
    const refreshSession = vi.fn()
      .mockResolvedValueOnce({ data: { session: null, user: null }, error: RETRYABLE_NETWORK_ERROR })
      .mockResolvedValueOnce({ data: { session: renewed, user: renewed.user }, error: null })
    const signInAnonymously = vi.fn().mockResolvedValue({
      data: { session: session(OTHER_USER_ID, secondsFromNow(3_600_000)), user: null },
      error: null,
    })
    const client = clientWithAuth({ getSession, refreshSession, signInAnonymously })

    const failed = await ensureAnonymousSession(client)

    expect(failed.ok).toBe(false)
    if (!failed.ok) {
      expect(failed.error.code).toBe('network')
    }
    expect(refreshSession).toHaveBeenCalledWith({ refresh_token: expired.refresh_token })
    expect(signInAnonymously).not.toHaveBeenCalled()

    const retried = await ensureAnonymousSession(client)

    expect(retried).toEqual({ ok: true, session: renewed })
    expect(signInAnonymously).not.toHaveBeenCalled()
  })

  it('treats a refresh that resolves without a session as a refusal, not a sign-in', async () => {
    const expired = session(USER_ID, secondsFromNow(-60_000))
    const signInAnonymously = vi.fn()
    const client = clientWithAuth({
      getSession: vi.fn().mockResolvedValue({ data: { session: expired }, error: null }),
      refreshSession: vi.fn().mockResolvedValue({ data: { session: null, user: null }, error: null }),
      signInAnonymously,
    })

    const result = await ensureAnonymousSession(client)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe('rejected')
    }
    expect(signInAnonymously).not.toHaveBeenCalled()
  })

  it('still signs in anonymously for a genuinely stored-session-free first use', async () => {
    const created = session(USER_ID, secondsFromNow(3_600_000))
    const getSession = vi.fn()
      .mockResolvedValueOnce({ data: { session: null }, error: null })
      .mockResolvedValue({ data: { session: created }, error: null })
    const signInAnonymously = vi.fn().mockResolvedValue({
      data: { session: created, user: created.user },
      error: null,
    })
    const client = clientWithAuth({ getSession, refreshSession: vi.fn(), signInAnonymously })

    await expect(ensureAnonymousSession(client)).resolves.toEqual({ ok: true, session: created })
    await expect(ensureAnonymousSession(client)).resolves.toEqual({ ok: true, session: created })

    expect(signInAnonymously).toHaveBeenCalledTimes(1)
  })
})
