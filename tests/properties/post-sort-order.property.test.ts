import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import { sortPosts } from '../../src/features/posts/post-sort'
import { postArrayArbitrary } from './arbitraries'

// Feature: ghostboard-shell, Property 2: Sort respects timestamp-then-id ordering
// Validates: Requirements 3.4
describe('Property 2: sort ordering', () => {
  it('orders by parsed epoch milliseconds then by mutationId code units', () => {
    fc.assert(
      fc.property(postArrayArbitrary, (posts) => {
        const sorted = sortPosts(posts)

        for (let index = 0; index + 1 < sorted.length; index += 1) {
          const current = sorted[index]
          const next = sorted[index + 1]
          if (current === undefined || next === undefined) {
            continue
          }

          const currentEpoch = Date.parse(current.clientCreatedAt)
          const nextEpoch = Date.parse(next.clientCreatedAt)
          expect(currentEpoch).toBeGreaterThanOrEqual(nextEpoch)

          if (currentEpoch === nextEpoch) {
            expect(current.mutationId <= next.mutationId).toBe(true)
          }
        }
      }),
      { numRuns: 100 },
    )
  })
})
