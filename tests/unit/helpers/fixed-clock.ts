import { vi } from 'vitest'

/** 2026-12-04T00:00:00.000Z, the project's baseline date. */
export const FIXED_NOW = Date.parse('2026-12-04T00:00:00.000Z')

export interface FixedClockOptions {
  now?: number
  random?: number
}

/**
 * Fakes only the Date and Math.random boundaries: no timers and no module
 * logic are replaced. Returns the restore function.
 */
export function installFixedClock(options: FixedClockOptions = {}): () => void {
  vi.useFakeTimers({ toFake: ['Date'], now: options.now ?? FIXED_NOW })
  const randomSpy =
    options.random === undefined ? undefined : vi.spyOn(Math, 'random').mockReturnValue(options.random)

  return () => {
    randomSpy?.mockRestore()
    vi.useRealTimers()
  }
}
