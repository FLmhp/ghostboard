export interface LatestRequestGuard {
  /** Issues a new monotonically increasing token and makes it the current one. */
  issue(): number
  /** True only for the most recently issued token. */
  isCurrent(token: number): boolean
}

/**
 * The single normative guard for stale async responses. Never compares board
 * ids: revisiting a board or pressing Retry twice must still discard the
 * earlier response.
 */
export function createLatestRequestGuard(): LatestRequestGuard {
  let latest = 0
  return {
    issue() {
      latest += 1
      return latest
    },
    isCurrent(token: number) {
      return token === latest
    },
  }
}
