import { useCallback, useEffect, useRef, useState } from 'react'

import type { DexieRepository } from '../../db/repositories/dexie-repository'
import {
  ensureAnonymousSession,
  supabase,
  type AnonymousAuthError,
} from '../../lib/supabase-client'
import {
  digestErrorResponseSchema,
  digestResponseSchema,
  type DigestSuccess,
} from './digest-schema'
import { buildLocalDigest, LOCAL_DIGEST_POST_LIMIT } from './local-digest'

export type DigestFailureCode =
  | 'offline'
  | 'network'
  | 'auth'
  | 'rate-limited'
  | 'unavailable'
  | 'provider-fallback'
  | 'invalid-response'
  | 'invalid-input'
  | 'local-read'

export interface DigestFailure {
  code: DigestFailureCode
  /** Display-safe: fixed copy, never a raw provider or server message. */
  message: string
  recoverable: boolean
}

/** Where the rendered digest was actually built. */
export type DigestOrigin = 'hosted' | 'device'

const FAILURES: Record<DigestFailureCode, DigestFailure> = {
  offline: {
    code: 'offline',
    message: 'You are offline. This fallback uses only posts stored on this device.',
    recoverable: true,
  },
  network: {
    code: 'network',
    message: 'Could not reach the digest service. This fallback uses only posts stored on this device.',
    recoverable: true,
  },
  auth: {
    code: 'auth',
    message: 'The digest service could not verify this session. This fallback was built on this device.',
    recoverable: true,
  },
  'rate-limited': {
    code: 'rate-limited',
    message: 'Too many digest requests. Wait up to a minute before clicking Retry. This fallback was built on this device.',
    recoverable: true,
  },
  unavailable: {
    code: 'unavailable',
    message: 'The digest service is unavailable right now. This fallback was built on this device.',
    recoverable: true,
  },
  'provider-fallback': {
    code: 'provider-fallback',
    message: 'No model digest was available. Wait up to a minute before clicking Retry.',
    recoverable: true,
  },
  'invalid-response': {
    code: 'invalid-response',
    message: 'The digest service returned an unexpected result. This fallback was built on this device.',
    recoverable: true,
  },
  'invalid-input': {
    code: 'invalid-input',
    message: 'The digest request was rejected. This fallback was built on this device.',
    recoverable: false,
  },
  'local-read': {
    code: 'local-read',
    message: 'Posts stored on this device could not be read. Try again.',
    recoverable: true,
  },
}

export type DigestFailureInput =
  | { source: 'offline' }
  | { source: 'transport' }
  | { source: 'auth'; error: AnonymousAuthError }
  | { source: 'status'; status?: number }
  | { source: 'envelope'; code: string }
  | { source: 'schema' }
  | { source: 'local-read' }

function failureForStatus(status: number): DigestFailure {
  if (status === 429) {
    return FAILURES['rate-limited']
  }
  if (status === 401 || status === 403) {
    return FAILURES.auth
  }
  if (status === 400 || status === 422) {
    return FAILURES['invalid-input']
  }
  return FAILURES.unavailable
}

function failureForAuth(error: AnonymousAuthError): DigestFailure {
  switch (error.code) {
    case 'rate-limited':
      return FAILURES['rate-limited']
    case 'timeout':
    case 'network':
      return FAILURES.network
    case 'anonymous-disabled':
      return {
        code: 'auth',
        message: 'Anonymous sign-in is disabled, so the digest service is unavailable. This fallback was built on this device.',
        recoverable: false,
      }
    case 'not-configured':
      return FAILURES.unavailable
    case 'rejected':
    default:
      return FAILURES.auth
  }
}

function failureForEnvelope(code: string): DigestFailure {
  const normalized = code.trim().toLowerCase().replace(/[\s_]+/g, '-')
  if (normalized.includes('rate') || normalized.includes('throttle') || normalized.includes('limit')) {
    return FAILURES['rate-limited']
  }
  if (normalized.includes('auth') || normalized.includes('unauthor') || normalized.includes('session')) {
    return FAILURES.auth
  }
  if (
    normalized.includes('invalid-input')
    || normalized === 'invalid-request'
    || normalized.includes('validation')
    || normalized.includes('bad-request')
  ) {
    return FAILURES['invalid-input']
  }
  if (normalized.includes('invalid-response') || normalized.includes('schema')) {
    return FAILURES['invalid-response']
  }
  return FAILURES.unavailable
}

/** Maps every hosted failure onto fixed, user-safe copy and retry advice. */
export function classifyDigestFailure(input: DigestFailureInput): DigestFailure {
  switch (input.source) {
    case 'offline':
      return FAILURES.offline
    case 'transport':
      return FAILURES.network
    case 'schema':
      return FAILURES['invalid-response']
    case 'local-read':
      return FAILURES['local-read']
    case 'auth':
      return failureForAuth(input.error)
    case 'status':
      return input.status === undefined ? FAILURES.network : failureForStatus(input.status)
    case 'envelope':
      return failureForEnvelope(input.code)
  }
}

interface HostedErrorDetails {
  status?: number
  envelopeCode?: string
}

/**
 * Non-2xx Edge Function responses carry the original Response in `context`.
 * Only a schema-valid error envelope contributes a code; everything else is
 * classified from the status alone.
 */
async function readHostedError(error: unknown): Promise<HostedErrorDetails> {
  const shape = typeof error === 'object' && error !== null
    ? (error as Record<string, unknown>)
    : {}
  const context = shape.context

  if (context instanceof Response) {
    const { status } = context
    let body: unknown
    try {
      body = await context.json()
    } catch {
      body = undefined
    }
    const envelope = digestErrorResponseSchema.safeParse(body)
    return {
      status,
      envelopeCode: envelope.success ? envelope.data.error.code : undefined,
    }
  }

  return typeof shape.status === 'number' ? { status: shape.status } : {}
}

interface DigestOutcome {
  result: DigestSuccess | null
  origin: DigestOrigin | null
  failure: DigestFailure | null
}

async function buildDeviceFallback(
  repository: Pick<DexieRepository, 'listRecentPosts'>,
  failure: DigestFailure | null,
): Promise<DigestOutcome> {
  const listed = await repository.listRecentPosts(LOCAL_DIGEST_POST_LIMIT)
  return listed.ok
    ? { result: buildLocalDigest(listed.value), origin: 'device', failure }
    : { result: null, origin: null, failure: FAILURES['local-read'] }
}

async function generateDigest(
  repository: Pick<DexieRepository, 'listRecentPosts'>,
): Promise<DigestOutcome> {
  if (supabase === null) {
    return buildDeviceFallback(repository, null)
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return buildDeviceFallback(repository, classifyDigestFailure({ source: 'offline' }))
  }

  const session = await ensureAnonymousSession(supabase)
  if (!session.ok) {
    return buildDeviceFallback(
      repository,
      classifyDigestFailure({ source: 'auth', error: session.error }),
    )
  }

  const invoked = await supabase.functions.invoke('digest-posts', {
    body: {},
    timeout: 30_000,
  }).catch(() => null)
  if (invoked === null) {
    return buildDeviceFallback(repository, FAILURES.network)
  }

  if (invoked.error !== null) {
    const details = await readHostedError(invoked.error)
    const failure = details.envelopeCode === undefined
      ? classifyDigestFailure({ source: 'status', status: details.status })
      : classifyDigestFailure({ source: 'envelope', code: details.envelopeCode })
    return buildDeviceFallback(repository, failure)
  }

  const parsed = digestResponseSchema.safeParse(invoked.data)
  if (!parsed.success) {
    return buildDeviceFallback(repository, classifyDigestFailure({ source: 'schema' }))
  }
  if (!parsed.data.ok) {
    return buildDeviceFallback(
      repository,
      classifyDigestFailure({ source: 'envelope', code: parsed.data.error.code }),
    )
  }

  return {
    result: parsed.data,
    origin: 'hosted',
    failure: parsed.data.mode === 'local-fallback' ? FAILURES['provider-fallback'] : null,
  }
}

export interface DigestState {
  result: DigestSuccess | null
  origin: DigestOrigin | null
  failure: DigestFailure | null
  pending: boolean
}

export interface UseDigestResult extends DigestState {
  /** True when this build can call a hosted digest function. */
  hostedEnabled: boolean
  generate: () => void
  retry: () => void
}

/**
 * Owns digest generation only. Composer drafts, submission and the sync
 * outbox are untouched, so a slow digest can never block posting.
 */
export function useDigest(
  repository: Pick<DexieRepository, 'listRecentPosts'>,
): UseDigestResult {
  const [state, setState] = useState<DigestState>({
    result: null,
    origin: null,
    failure: null,
    pending: false,
  })
  const activeRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const generate = useCallback(() => {
    if (activeRef.current) {
      return
    }
    activeRef.current = true
    setState((current) => ({ ...current, pending: true }))

    void generateDigest(repository)
      .then((outcome) => {
        if (!mountedRef.current) {
          return
        }
        setState({
          result: outcome.result,
          origin: outcome.origin,
          failure: outcome.failure,
          pending: false,
        })
      })
      .catch(() => {
        if (!mountedRef.current) {
          return
        }
        setState((current) => ({
          ...current,
          failure: classifyDigestFailure({ source: 'transport' }),
          pending: false,
        }))
      })
      .finally(() => {
        activeRef.current = false
      })
  }, [repository])

  return {
    ...state,
    hostedEnabled: supabase !== null,
    generate,
    retry: generate,
  }
}
