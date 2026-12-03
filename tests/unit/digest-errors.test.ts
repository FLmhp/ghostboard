import { describe, expect, it } from 'vitest'

import {
  classifyDigestFailure,
  type DigestFailureCode,
} from '../../src/features/digest/use-digest'

const FIXED_CASES: Array<{
  name: string
  input: Parameters<typeof classifyDigestFailure>[0]
  code: DigestFailureCode
  recoverable: boolean
}> = [
  {
    name: 'offline',
    input: { source: 'offline' },
    code: 'offline',
    recoverable: true,
  },
  {
    name: 'a transport failure',
    input: { source: 'transport' },
    code: 'network',
    recoverable: true,
  },
  {
    name: 'a schema mismatch',
    input: { source: 'schema' },
    code: 'invalid-response',
    recoverable: true,
  },
  {
    name: 'an unreadable local database',
    input: { source: 'local-read' },
    code: 'local-read',
    recoverable: true,
  },
  {
    name: 'a missing status',
    input: { source: 'status' },
    code: 'network',
    recoverable: true,
  },
  {
    name: 'HTTP 429',
    input: { source: 'status', status: 429 },
    code: 'rate-limited',
    recoverable: true,
  },
  {
    name: 'HTTP 401',
    input: { source: 'status', status: 401 },
    code: 'auth',
    recoverable: true,
  },
  {
    name: 'HTTP 403',
    input: { source: 'status', status: 403 },
    code: 'auth',
    recoverable: true,
  },
  {
    name: 'HTTP 400',
    input: { source: 'status', status: 400 },
    code: 'invalid-input',
    recoverable: false,
  },
  {
    name: 'HTTP 422',
    input: { source: 'status', status: 422 },
    code: 'invalid-input',
    recoverable: false,
  },
  {
    name: 'HTTP 404',
    input: { source: 'status', status: 404 },
    code: 'unavailable',
    recoverable: true,
  },
  {
    name: 'HTTP 503',
    input: { source: 'status', status: 503 },
    code: 'unavailable',
    recoverable: true,
  },
]

describe('classifyDigestFailure', () => {
  it.each(FIXED_CASES)('maps $name to $code', ({ input, code, recoverable }) => {
    const failure = classifyDigestFailure(input)
    expect(failure.code).toBe(code)
    expect(failure.recoverable).toBe(recoverable)
    expect(failure.message.length).toBeGreaterThan(0)
  })

  it.each([
    ['rate_limited', 'rate-limited', true],
    ['rate-limit', 'rate-limited', true],
    ['throttled', 'rate-limited', true],
    ['unauthorized', 'auth', true],
    ['auth-required', 'auth', true],
    ['invalid_input', 'invalid-input', false],
    ['invalid_request', 'invalid-input', false],
    ['validation', 'invalid-input', false],
    ['invalid-response', 'invalid-response', true],
    ['schema_mismatch', 'invalid-response', true],
    ['provider_error', 'unavailable', true],
    ['timeout', 'unavailable', true],
    ['something-new', 'unavailable', true],
  ] as const)(
    'maps the %s error code deterministically',
    (code, expectedCode, recoverable) => {
      const failure = classifyDigestFailure({ source: 'envelope', code })
      expect(failure.code).toBe(expectedCode)
      expect(failure.recoverable).toBe(recoverable)
    },
  )

  it('never copies the raw error code into display copy', () => {
    const failure = classifyDigestFailure({
      source: 'envelope',
      code: 'provider stack: sk-secret prompt body',
    })

    expect(failure.message).not.toContain('sk-secret')
    expect(failure.message).not.toContain('provider stack')
    expect(failure.message).toBe(
      'The digest service is unavailable right now. This fallback was built on this device.',
    )
  })

  it('maps anonymous auth failures onto safe, retry-aware copy', () => {
    const timedOut = classifyDigestFailure({
      source: 'auth',
      error: { code: 'timeout', message: 'raw timeout detail', retryable: true },
    })
    expect(timedOut.code).toBe('network')
    expect(timedOut.recoverable).toBe(true)
    expect(timedOut.message).not.toContain('raw timeout detail')

    const offline = classifyDigestFailure({
      source: 'auth',
      error: { code: 'network', message: 'raw fetch detail', retryable: true },
    })
    expect(offline.code).toBe('network')

    const throttled = classifyDigestFailure({
      source: 'auth',
      error: { code: 'rate-limited', message: 'raw rate detail', retryable: true },
    })
    expect(throttled.code).toBe('rate-limited')

    const disabled = classifyDigestFailure({
      source: 'auth',
      error: { code: 'anonymous-disabled', message: 'raw config detail', retryable: false },
    })
    expect(disabled.code).toBe('auth')
    expect(disabled.recoverable).toBe(false)
    expect(disabled.message).not.toContain('raw config detail')

    const rejected = classifyDigestFailure({
      source: 'auth',
      error: { code: 'rejected', message: 'raw rejection detail', retryable: true },
    })
    expect(rejected.code).toBe('auth')
    expect(rejected.recoverable).toBe(true)
  })
})
