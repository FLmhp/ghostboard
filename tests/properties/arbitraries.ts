import fc from 'fast-check'

import type { Post, PostOrigin } from '../../src/types/post'
import type { SyncStatus } from '../../src/types/sync'

const MIN_EPOCH = Date.parse('2000-01-01T00:00:00.000Z')
const MAX_EPOCH = Date.parse('2030-01-01T00:00:00.000Z')

/** A canonical timestamp: exactly what Date.prototype.toISOString() returns. */
export const canonicalTimestampArbitrary: fc.Arbitrary<string> = fc
  .integer({ min: MIN_EPOCH, max: MAX_EPOCH })
  .map((epoch) => new Date(epoch).toISOString())

export const uuidArbitrary: fc.Arbitrary<string> = fc.uuid()

export const tagArbitrary: fc.Arbitrary<string> = fc.string({ minLength: 1, maxLength: 24 })

export const tagsArbitrary: fc.Arbitrary<string[]> = fc.array(tagArbitrary, { maxLength: 5 })

const titleArbitrary: fc.Arbitrary<string> = fc.string({ minLength: 1, maxLength: 100 })
const contentArbitrary: fc.Arbitrary<string> = fc.string({ minLength: 1, maxLength: 2000 })

export const syncStatusArbitrary: fc.Arbitrary<SyncStatus | null> = fc.constantFrom<SyncStatus | null>(
  null,
  'pending',
  'syncing',
  'synced',
  'failed',
)

export const postOriginArbitrary: fc.Arbitrary<PostOrigin> = fc.constantFrom<PostOrigin>(
  'mock-seed',
  'local-demo',
)

export const postArbitrary: fc.Arbitrary<Post> = fc.record({
  mutationId: uuidArbitrary,
  boardId: uuidArbitrary,
  authorLabel: fc.constantFrom('GUEST', 'ARCHIVIST', 'MOD'),
  title: titleArbitrary,
  content: contentArbitrary,
  tags: tagsArbitrary,
  clientCreatedAt: canonicalTimestampArbitrary,
  syncStatus: syncStatusArbitrary,
  origin: postOriginArbitrary,
})

export const postArrayArbitrary: fc.Arbitrary<Post[]> = fc.array(postArbitrary, { maxLength: 12 })

/**
 * Characters that make the validator's code-point counting, trimming and
 * newline rules observable: astral-plane code points, CRLF, lone CR, lone LF,
 * the zero-width space (not trimmed by String.prototype.trim) and ordinary
 * ASCII whitespace.
 */
const interestingCharacter = fc.constantFrom(
  'a',
  'Z',
  ' ',
  '\t',
  '\n',
  '\r',
  '\u00e9',
  '\u4e2d',
  '\u{1f600}',
  '\u{1f9d1}',
  '\u200b',
)

const generatedText = fc.string({ unit: interestingCharacter, maxLength: 120 })

const boundaryText = fc.constantFrom(
  '',
  ' ',
  '   \n\t ',
  'a'.repeat(100),
  'a'.repeat(101),
  'a'.repeat(2000),
  'a'.repeat(2001),
  '\u{1f600}'.repeat(100),
  '\u{1f600}'.repeat(101),
  '\u{1f600}'.repeat(2000),
  '\u{1f600}'.repeat(2001),
  `  ${'a'.repeat(99)}  `,
  `  ${'a'.repeat(201)}  `,
  'a\nb',
  'a\r\nb',
  '\u200b',
)

export const textArbitrary: fc.Arbitrary<string> = fc.oneof(
  { weight: 3, arbitrary: generatedText },
  { weight: 2, arbitrary: boundaryText },
)

export const postInputArbitrary: fc.Arbitrary<{ title: string; content: string }> = fc.record({
  title: textArbitrary,
  content: textArbitrary,
})

/** A small deterministic shuffle so a generated seed produces one permutation. */
export function shuffleWithSeed<T>(items: readonly T[], seed: number): T[] {
  const result = [...items]
  let state = seed >>> 0
  for (let index = result.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const swapIndex = state % (index + 1)
    const current = result[index]
    const other = result[swapIndex]
    if (current !== undefined && other !== undefined) {
      result[index] = other
      result[swapIndex] = current
    }
  }
  return result
}
