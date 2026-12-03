import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import {
  buildLocalDigest,
  sanitizeDigestText,
} from '../../src/features/digest/local-digest'
import { digestResponseSchema } from '../../src/features/digest/digest-schema'
import { postArbitrary, shuffleWithSeed } from './arbitraries'

const GENERATED_AT = '2026-12-04T09:30:00.000Z'
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

const postsArbitrary = fc.uniqueArray(postArbitrary, {
  maxLength: 45,
  selector: (post) => post.mutationId,
})

describe('local digest properties', () => {
  it('always produces a schema-valid, aligned, deterministic digest', () => {
    fc.assert(
      fc.property(postsArbitrary, (posts) => {
        const first = buildLocalDigest(posts, GENERATED_AT)
        const second = buildLocalDigest(posts, GENERATED_AT)

        expect(second).toEqual(first)
        expect(digestResponseSchema.safeParse(first).success).toBe(true)
        expect(first.mode).toBe('local-fallback')
        expect(first.sources.map((source) => source.mutationId))
          .toEqual(first.digest.sourceMutationIds)
        expect(new Set(first.digest.sourceMutationIds).size)
          .toBe(first.digest.sourceMutationIds.length)

        const byId = new Map(posts.map((post) => [post.mutationId, post]))
        for (const source of first.sources) {
          const sourcePost = byId.get(source.mutationId)
          expect(sourcePost).toBeDefined()
          expect(source.title).toBe(sanitizeDigestText(sourcePost!.title, 200))
        }

        const createdAt = first.sources.map((source) => byId.get(source.mutationId)!.clientCreatedAt)
        for (let index = 1; index < createdAt.length; index += 1) {
          expect(createdAt[index - 1]! >= createdAt[index]!).toBe(true)
        }

        const texts = [
          ...first.digest.important,
          ...first.digest.events,
          ...first.digest.topics,
          ...first.sources.map((source) => source.title),
        ]
        for (const text of texts) {
          expect(LONE_SURROGATE.test(text)).toBe(false)
        }
      }),
      { numRuns: 120 },
    )
  })

  it('never exceeds its text bound or splits a surrogate pair', () => {
    fc.assert(
      fc.property(
        fc.string({ maxLength: 300 }),
        fc.integer({ min: 0, max: 200 }),
        (value, maxLength) => {
          const text = sanitizeDigestText(value, maxLength)
          expect(text.length).toBeLessThanOrEqual(maxLength)
          expect(LONE_SURROGATE.test(text)).toBe(false)
        },
      ),
      { numRuns: 120 },
    )
  })

  it('does not depend on the order of the supplied rows', () => {
    fc.assert(
      fc.property(postsArbitrary, (posts) => {
        const shuffled = shuffleWithSeed(posts, posts.length + 17)
        expect(buildLocalDigest(shuffled, GENERATED_AT))
          .toEqual(buildLocalDigest(posts, GENERATED_AT))
      }),
      { numRuns: 120 },
    )
  })
})
