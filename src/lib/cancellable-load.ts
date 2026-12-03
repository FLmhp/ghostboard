export type LoadOutcome<T> = { ok: true; value: T } | { ok: false; error: unknown }

/**
 * Starts one cancellable load. The cancellation flag is local to this
 * invocation, so React StrictMode's discard-and-remount cycle never leaves a
 * permanent "cancelled" state behind. `apply` is called at most once, and only
 * while this invocation is still current.
 */
export function startCancellableLoad<T>(
  load: () => Promise<T>,
  apply: (outcome: LoadOutcome<T>) => void,
): () => void {
  let cancelled = false

  void load().then(
    (value) => {
      if (!cancelled) {
        apply({ ok: true, value })
      }
    },
    (error: unknown) => {
      if (!cancelled) {
        apply({ ok: false, error })
      }
    },
  )

  return () => {
    cancelled = true
  }
}
