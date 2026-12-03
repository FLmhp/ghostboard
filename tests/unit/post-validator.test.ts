import { describe, expect, it } from 'vitest'

import { countCharacters, validatePostInput } from '../../src/lib/post-validator'

const ASTRAL = '\u{1f600}'
const ZERO_WIDTH_SPACE = '\u200b'

describe('countCharacters', () => {
  it('counts code points, not UTF-16 units', () => {
    expect(countCharacters(ASTRAL.repeat(50))).toBe(50)
    expect(countCharacters('abc')).toBe(3)
  })

  it('trims only the start and end', () => {
    expect(countCharacters('  abc  ')).toBe(3)
    expect(countCharacters('a b')).toBe(3)
    expect(countCharacters('\n\t')).toBe(0)
  })

  it('counts an interior LF as one code point and CRLF as two', () => {
    expect(countCharacters('a\nb')).toBe(3)
    expect(countCharacters('a\r\nb')).toBe(4)
  })
})

describe('validatePostInput', () => {
  it('accepts a valid input and returns trimmed values', () => {
    const result = validatePostInput({ title: '  Hello  ', content: '  World  ' })
    expect(result).toEqual({ valid: true, value: { title: 'Hello', content: 'World' } })
  })

  it('rejects empty values with field-specific errors', () => {
    const result = validatePostInput({ title: '', content: '' })
    expect(result.valid).toBe(false)
    if (!result.valid) {
      expect(result.errors.title).toBe('Title is required.')
      expect(result.errors.content).toBe('Content is required.')
    }
  })

  it('rejects whitespace-only values', () => {
    const result = validatePostInput({ title: '   \n\t ', content: ' \r\n ' })
    expect(result.valid).toBe(false)
    if (!result.valid) {
      expect(result.errors.title).toBe('Title is required.')
      expect(result.errors.content).toBe('Content is required.')
    }
  })

  it('accepts exactly 100 title characters and rejects 101', () => {
    expect(validatePostInput({ title: 'a'.repeat(100), content: 'body' }).valid).toBe(true)
    const result = validatePostInput({ title: 'a'.repeat(101), content: 'body' })
    expect(result.valid).toBe(false)
    if (!result.valid) {
      expect(result.errors.title).toContain('100')
    }
  })

  it('accepts exactly 2000 content characters and rejects 2001', () => {
    expect(validatePostInput({ title: 'title', content: 'a'.repeat(2000) }).valid).toBe(true)
    const result = validatePostInput({ title: 'title', content: 'a'.repeat(2001) })
    expect(result.valid).toBe(false)
    if (!result.valid) {
      expect(result.errors.content).toContain('2000')
    }
  })

  it('counts astral-plane characters as one code point each', () => {
    // 100 emoji are 200 UTF-16 units: a .length-based check would reject this.
    expect(validatePostInput({ title: ASTRAL.repeat(100), content: 'body' }).valid).toBe(true)
    expect(validatePostInput({ title: 'title', content: ASTRAL.repeat(2000) }).valid).toBe(true)
    expect(validatePostInput({ title: ASTRAL.repeat(101), content: 'body' }).valid).toBe(false)
    expect(validatePostInput({ title: 'title', content: ASTRAL.repeat(2001) }).valid).toBe(false)
  })

  it('treats a zero-width-space-only value as non-blank', () => {
    expect(validatePostInput({ title: ZERO_WIDTH_SPACE, content: 'body' }).valid).toBe(true)
  })

  it('keeps interior newlines exactly as entered', () => {
    const result = validatePostInput({ title: 'title', content: '  first\r\nsecond\nthird  ' })
    expect(result).toEqual({
      valid: true,
      value: { title: 'title', content: 'first\r\nsecond\nthird' },
    })
  })

  it('counts a 100-code-point title with an interior newline as valid', () => {
    const title = `${'a'.repeat(98)}\na`
    expect(countCharacters(title)).toBe(100)
    expect(validatePostInput({ title, content: 'body' }).valid).toBe(true)
  })

  it('reports both fields when both are invalid', () => {
    const result = validatePostInput({ title: 'a'.repeat(101), content: 'a'.repeat(2001) })
    expect(result.valid).toBe(false)
    if (!result.valid) {
      expect(result.errors.title).toBeDefined()
      expect(result.errors.content).toBeDefined()
    }
  })
})
