import { describe, expect, it } from 'vitest'

import {
  DIGEST_LIMITS,
  digestResponseSchema,
  digestSchema,
} from '../../src/features/digest/digest-schema'

const ID_A = '00000000-0000-4000-8000-000000000001'
const ID_B = '00000000-0000-4000-8000-000000000002'

const validDigest = {
  important: ['Server maintenance tonight'],
  events: ['Retro computing club meetup'],
  topics: ['campus', 'library'],
  priority: 'medium',
  sourceMutationIds: [ID_A],
}

function successEnvelope(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ok: true,
    digest: validDigest,
    generatedAt: '2026-12-04T09:00:00.000Z',
    mode: 'llm',
    model: 'glm-4.7-flash',
    sources: [{ mutationId: ID_A, title: 'Server maintenance tonight' }],
    ...overrides,
  }
}

describe('digestSchema', () => {
  it('accepts a digest at every documented bound', () => {
    const digest = {
      important: Array.from({ length: DIGEST_LIMITS.important }, () => 'a'.repeat(200)),
      events: Array.from({ length: DIGEST_LIMITS.events }, () => 'b'.repeat(200)),
      topics: Array.from({ length: DIGEST_LIMITS.topics }, (_, index) => `${index}`.padEnd(60, 'c')),
      priority: 'high',
      sourceMutationIds: Array.from(
        { length: DIGEST_LIMITS.sources },
        (_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      ),
    }

    expect(digestSchema.safeParse(digest).success).toBe(true)
  })

  it('rejects more than five important items', () => {
    const digest = { ...validDigest, important: Array.from({ length: 6 }, () => 'item') }
    expect(digestSchema.safeParse(digest).success).toBe(false)
  })

  it('rejects an important item longer than 200 characters', () => {
    const digest = { ...validDigest, important: ['a'.repeat(201)] }
    expect(digestSchema.safeParse(digest).success).toBe(false)
  })

  it('rejects more than five events', () => {
    const digest = { ...validDigest, events: Array.from({ length: 6 }, () => 'event') }
    expect(digestSchema.safeParse(digest).success).toBe(false)
  })

  it('rejects more than eight topics', () => {
    const digest = { ...validDigest, topics: Array.from({ length: 9 }, (_, index) => `topic ${index}`) }
    expect(digestSchema.safeParse(digest).success).toBe(false)
  })

  it('rejects a topic longer than 60 characters', () => {
    const digest = { ...validDigest, topics: ['t'.repeat(61)] }
    expect(digestSchema.safeParse(digest).success).toBe(false)
  })

  it('rejects an unknown priority and an unknown mode', () => {
    expect(digestSchema.safeParse({ ...validDigest, priority: 'urgent' }).success).toBe(false)
    expect(digestResponseSchema.safeParse(successEnvelope({ mode: 'model' })).success).toBe(false)
  })

  it('rejects source identifiers that are not UUIDs', () => {
    expect(digestSchema.safeParse({ ...validDigest, sourceMutationIds: ['post-1'] }).success).toBe(false)
  })

  it('rejects more than twenty source identifiers', () => {
    const sourceMutationIds = Array.from(
      { length: 21 },
      (_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    )
    expect(digestSchema.safeParse({ ...validDigest, sourceMutationIds }).success).toBe(false)
  })

  it('accepts an empty digest', () => {
    const digest = {
      important: [],
      events: [],
      topics: [],
      priority: 'low',
      sourceMutationIds: [],
    }
    expect(digestSchema.safeParse(digest).success).toBe(true)
  })
})

describe('digestResponseSchema', () => {
  it('accepts a hosted success envelope', () => {
    const parsed = digestResponseSchema.safeParse(successEnvelope())
    expect(parsed.success).toBe(true)
  })

  it('requires a model name for AI and forbids one on a fallback', () => {
    expect(digestResponseSchema.safeParse(successEnvelope({ model: undefined })).success).toBe(false)
    expect(digestResponseSchema.safeParse(successEnvelope({ mode: 'local-fallback' })).success).toBe(false)
    expect(digestResponseSchema.safeParse(
      successEnvelope({ mode: 'local-fallback', model: undefined }),
    ).success).toBe(true)
  })

  it('accepts a stable error envelope', () => {
    const parsed = digestResponseSchema.safeParse({
      ok: false,
      error: { code: 'rate-limited', message: 'Wait a moment before retrying.' },
    })
    expect(parsed.success).toBe(true)
  })

  it('discriminates on a boolean ok field', () => {
    const parsed = digestResponseSchema.safeParse({
      ok: 'true',
      error: { code: 'x', message: 'y' },
    })
    expect(parsed.success).toBe(false)
  })

  it('requires sources to match the digest identifiers one for one', () => {
    const missing = successEnvelope({ sources: [] })
    expect(digestResponseSchema.safeParse(missing).success).toBe(false)
  })

  it('requires sources in the same order as the digest identifiers', () => {
    const digest = { ...validDigest, sourceMutationIds: [ID_A, ID_B] }
    const swapped = successEnvelope({
      digest,
      sources: [
        { mutationId: ID_B, title: 'Second' },
        { mutationId: ID_A, title: 'First' },
      ],
    })
    expect(digestResponseSchema.safeParse(swapped).success).toBe(false)
  })

  it('rejects duplicate source identifiers', () => {
    const digest = { ...validDigest, sourceMutationIds: [ID_A, ID_A] }
    const duplicated = successEnvelope({
      digest,
      sources: [
        { mutationId: ID_A, title: 'First' },
        { mutationId: ID_A, title: 'First again' },
      ],
    })
    expect(digestResponseSchema.safeParse(duplicated).success).toBe(false)
  })

  it('rejects a source title longer than 200 characters', () => {
    const long = successEnvelope({
      sources: [{ mutationId: ID_A, title: 't'.repeat(201) }],
    })
    expect(digestResponseSchema.safeParse(long).success).toBe(false)
  })

  it('rejects a generatedAt that is not ISO 8601', () => {
    const parsed = digestResponseSchema.safeParse(successEnvelope({ generatedAt: 'yesterday' }))
    expect(parsed.success).toBe(false)
  })

  it('rejects an error envelope without a code or message', () => {
    expect(digestResponseSchema.safeParse({ ok: false, error: { code: '', message: 'x' } }).success).toBe(false)
    expect(digestResponseSchema.safeParse({ ok: false, error: { code: 'x', message: '' } }).success).toBe(false)
  })
})
