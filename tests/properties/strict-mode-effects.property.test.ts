import fc from 'fast-check'
import { expect, it } from 'vitest'

import { startCancellableLoad, type LoadOutcome } from '../../src/lib/cancellable-load'

type Outcome = { type: 'value'; value: string } | { type: 'error'; message: string }

const outcomeArbitrary: fc.Arbitrary<Outcome> = fc.oneof(
  fc.record({ type: fc.constant('value' as const), value: fc.string({ maxLength: 10 }) }),
  fc.record({ type: fc.constant('error' as const), message: fc.string({ minLength: 1, maxLength: 10 }) }),
)

async function settle(promise: Promise<unknown>): Promise<void> {
  await promise
  await Promise.resolve()
}

// Feature: ghostboard-shell, Property 14: StrictMode double-invocation produces exactly one applied result
// Validates: Requirements 7.8
it('Property 14: a StrictMode double invocation applies exactly one result', async () => {
  await fc.assert(
    fc.asyncProperty(
      outcomeArbitrary,
      outcomeArbitrary,
      fc.boolean(),
      async (firstOutcome, secondOutcome, firstResolvesFirst) => {
        const first = Promise.withResolvers<string>()
        const second = Promise.withResolvers<string>()
        const applied: LoadOutcome<string>[] = []

        const cleanupFirst = startCancellableLoad<string>(() => first.promise, (outcome) =>
          applied.push(outcome),
        )
        cleanupFirst()
        startCancellableLoad<string>(() => second.promise, (outcome) => applied.push(outcome))

        const firstError = new Error(firstOutcome.type === 'error' ? firstOutcome.message : 'unused')
        const secondError = new Error(secondOutcome.type === 'error' ? secondOutcome.message : 'unused')

        const resolveFirst = () => {
          if (firstOutcome.type === 'value') {
            first.resolve(firstOutcome.value)
          } else {
            first.reject(firstError)
          }
        }
        const resolveSecond = () => {
          if (secondOutcome.type === 'value') {
            second.resolve(secondOutcome.value)
          } else {
            second.reject(secondError)
          }
        }

        if (firstResolvesFirst) {
          resolveFirst()
          await settle(first.promise.catch(() => undefined))
          resolveSecond()
          await settle(second.promise.catch(() => undefined))
        } else {
          resolveSecond()
          await settle(second.promise.catch(() => undefined))
          resolveFirst()
          await settle(first.promise.catch(() => undefined))
        }

        expect(applied).toHaveLength(1)
        const sole = applied[0]!
        if (secondOutcome.type === 'value') {
          expect(sole).toEqual({ ok: true, value: secondOutcome.value })
        } else {
          expect(sole.ok).toBe(false)
          if (!sole.ok) {
            expect(sole.error).toBe(secondError)
          }
        }
      },
    ),
    { numRuns: 100 },
  )
})
