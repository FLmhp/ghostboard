import { describe, expect, it } from 'vitest'

import type { LoadOutcome } from '../../src/lib/cancellable-load'
import { startCancellableLoad } from '../../src/lib/cancellable-load'

async function settle(promise: Promise<unknown>): Promise<void> {
  await promise
  await Promise.resolve()
}

describe('startCancellableLoad', () => {
  it.each(['first-resolves-first', 'second-resolves-first'] as const)(
    'applies only the surviving invocation (%s)',
    async (order) => {
      const first = Promise.withResolvers<string>()
      const second = Promise.withResolvers<string>()
      const applied: LoadOutcome<string>[] = []

      const cleanupFirst = startCancellableLoad<string>(() => first.promise, (outcome) => applied.push(outcome))
      cleanupFirst()
      startCancellableLoad<string>(() => second.promise, (outcome) => applied.push(outcome))

      if (order === 'first-resolves-first') {
        first.resolve('first')
        await settle(first.promise)
        second.resolve('second')
        await settle(second.promise)
      } else {
        second.resolve('second')
        await settle(second.promise)
        first.resolve('first')
        await settle(first.promise)
      }

      expect(applied).toEqual([{ ok: true, value: 'second' }])
    },
  )

  it('does not apply an error result after cleanup', async () => {
    const deferred = Promise.withResolvers<string>()
    const applied: LoadOutcome<string>[] = []

    const cleanup = startCancellableLoad<string>(() => deferred.promise, (outcome) => applied.push(outcome))
    cleanup()
    deferred.reject(new Error('boom'))

    await deferred.promise.catch(() => undefined)
    await Promise.resolve()

    expect(applied).toEqual([])
  })

  it('applies an error result when it is still current', async () => {
    const deferred = Promise.withResolvers<string>()
    const applied: LoadOutcome<string>[] = []
    const error = new Error('boom')

    startCancellableLoad<string>(() => deferred.promise, (outcome) => applied.push(outcome))
    deferred.reject(error)

    await deferred.promise.catch(() => undefined)
    await Promise.resolve()

    expect(applied).toHaveLength(1)
    expect(applied[0]?.ok).toBe(false)
    if (applied[0]?.ok === false) {
      expect(applied[0].error).toBe(error)
    }
  })
})
