import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import { sortPosts } from '../../src/features/posts/post-sort'
import { postArrayArbitrary, shuffleWithSeed } from './arbitraries'

// Feature: ghostboard-shell, Property 1: Sort idempotence and permutation independence
// Validates: Requirements 3.4, 3.5
describe('Property 1: sort idempotence and permutation independence', () => {
  it('is idempotent and independent of the input permutation', () => {
    fc.assert(
      fc.property(postArrayArbitrary, fc.nat(), (posts, seed) => {
        const sorted = sortPosts(posts)

        expect(sortPosts(sorted)).toEqual(sorted)
        expect(sortPosts(shuffleWithSeed(posts, seed))).toEqual(sorted)
        expect(sortPosts([...posts].reverse())).toEqual(sorted)
      }),
      { numRuns: 100 },
    )
  })
})
