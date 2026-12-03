import fc from 'fast-check'
import { expect, it } from 'vitest'

import { createLatestRequestGuard } from '../../src/features/posts/latest-request-guard'
import { shuffleWithSeed } from './arbitraries'

interface Request {
  boardId: string
  responseIndex: number
}

const requestArbitrary: fc.Arbitrary<Request> = fc.record({
  boardId: fc.constantFrom('board-a', 'board-b', 'board-c'),
  responseIndex: fc.integer({ min: 0, max: 1000 }),
})

const PERMUTATIONS_OF_THREE: readonly (readonly number[])[] = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
]

/**
 * Issues every token before resolving anything, then resolves the deferreds in
 * `order`. Every response that passes `isCurrent` is recorded, so an
 * implementation that applies a stale response and later overwrites it cannot
 * hide behind the final value.
 */
async function runSequence(
  requests: readonly Request[],
  order: readonly number[],
): Promise<number[]> {
  const guard = createLatestRequestGuard()
  const deferreds = requests.map(() => Promise.withResolvers<number>())
  const tokens = requests.map(() => guard.issue())
  const applied: number[] = []

  requests.forEach((_, index) => {
    void deferreds[index]!.promise.then((value: number) => {
      if (guard.isCurrent(tokens[index]!)) {
        applied.push(value)
      }
    })
  })

  for (const index of order) {
    deferreds[index]!.resolve(requests[index]!.responseIndex)
    await deferreds[index]!.promise
    await Promise.resolve()
  }

  return applied
}

// Feature: ghostboard-shell, Property 10: Only the latest issued post-list request is ever applied
// Validates: Requirements 7.5
it('Property 10: only the latest issued request is applied', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(requestArbitrary, { minLength: 1, maxLength: 8 }),
      fc.nat(),
      async (requests, seed) => {
        const order = shuffleWithSeed(
          requests.map((_, index) => index),
          seed,
        )
        const applied = await runSequence(requests, order)

        expect(applied).toHaveLength(1)
        expect(applied).toEqual([requests.at(-1)!.responseIndex])
      },
    ),
    { numRuns: 100 },
  )
})

it('Property 10: A -> B -> A applies only the last response for every resolution order', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 0, max: 1000 }),
      fc.integer({ min: 0, max: 1000 }),
      fc.integer({ min: 0, max: 1000 }),
      fc.constantFrom<readonly number[]>(...PERMUTATIONS_OF_THREE),
      async (firstValue, secondValue, thirdValue, order) => {
        const requests: Request[] = [
          { boardId: 'board-a', responseIndex: firstValue },
          { boardId: 'board-b', responseIndex: secondValue },
          { boardId: 'board-a', responseIndex: thirdValue },
        ]

        const applied = await runSequence(requests, order)

        expect(applied).toEqual([thirdValue])
      },
    ),
    { numRuns: 100 },
  )
})

it('Property 10: duplicate retries on one board discard the stale responses', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 0, max: 1000 }),
      fc.integer({ min: 0, max: 1000 }),
      fc.integer({ min: 0, max: 1000 }),
      fc.constantFrom<readonly number[]>(...PERMUTATIONS_OF_THREE),
      async (firstValue, secondValue, thirdValue, order) => {
        const requests: Request[] = [
          { boardId: 'board-a', responseIndex: firstValue },
          { boardId: 'board-a', responseIndex: secondValue },
          { boardId: 'board-a', responseIndex: thirdValue },
        ]

        const applied = await runSequence(requests, order)

        expect(applied).toEqual([thirdValue])
      },
    ),
    { numRuns: 100 },
  )
})
