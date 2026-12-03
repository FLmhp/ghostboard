import fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import { validatePostInput } from '../../src/lib/post-validator'
import { postInputArbitrary } from './arbitraries'

// Feature: ghostboard-shell, Property 3: Validator accepts exactly the in-range, non-blank inputs
// Validates: Requirements 4.2, 4.3, 4.4, 4.5
describe('Property 3: validator range acceptance', () => {
  it('accepts exactly the in-range, non-blank title and content', () => {
    fc.assert(
      fc.property(postInputArbitrary, ({ title, content }) => {
        const result = validatePostInput({ title, content })
        const titleCount = [...title.trim()].length
        const contentCount = [...content.trim()].length
        const titleValid = titleCount >= 1 && titleCount <= 100
        const contentValid = contentCount >= 1 && contentCount <= 2000

        expect(result.valid).toBe(titleValid && contentValid)

        if (result.valid) {
          expect(result.value.title).toBe(title.trim())
          expect(result.value.content).toBe(content.trim())
          return
        }

        expect(Boolean(result.errors.title)).toBe(!titleValid)
        expect(Boolean(result.errors.content)).toBe(!contentValid)

        if (!titleValid && titleCount > 100) {
          expect(result.errors.title).toContain('100')
        }
        if (!contentValid && contentCount > 2000) {
          expect(result.errors.content).toContain('2000')
        }
      }),
      { numRuns: 100 },
    )
  })
})
