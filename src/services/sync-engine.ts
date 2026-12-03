import type { QueuedPost, SyncStore } from '../db/repositories/sync-store'
import { SyncStoreFailure } from '../db/repositories/sync-store'
import type { RepositoryResult } from '../db/repositories/post-repository'
import type { Post } from '../types/post'
import type { SyncTransport } from './sync-transport'

/**
 * Backoff before retries 1 through 4 (5s, 15s, 45s, 2m). The fifth failure is
 * terminal, so no delay follows it; see `RETRY_CEILING_MS` for the plan's cap.
 */
export const RETRY_DELAYS_MS = [5_000, 15_000, 45_000, 120_000] as const

/**
 * Ceiling of the backoff schedule (5m). A mutation reaches `MAX_ATTEMPTS` on
 * its fifth failure, so this delay is never scheduled: it documents where the
 * schedule would stop, replacing the terminal +24h marker in that slot.
 */
export const RETRY_CEILING_MS = 300_000

/** Five attempts total: four scheduled retries, then one terminal failure. */
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1

/** Marker stored on a terminal failure so no automatic attempt can follow it. */
export const TERMINAL_RETRY_MS = 24 * 60 * 60 * 1000

export const SYNC_ERROR_MESSAGES = {
  network: 'The network is unavailable. Your post is still queued on this device.',
  storage: 'Local storage could not be updated. Your post is still queued for a safe retry.',
  ackMismatch: 'The server acknowledged a different post, so it was not marked as synced.',
  unexpected: 'Sync stopped unexpectedly. Your posts are still queued on this device.',
} as const

export interface SyncReport {
  /**
   * Mutations settled in this round: acknowledged by the server and committed
   * locally, or already committed by another tab before this round could act.
   */
  pushed: number
  /** Mutations whose remote push failed in this round (including mismatched ACKs). */
  failed: number
  /** Remote posts received by the pull step (some may have been skipped locally). */
  pulled: number
  /** User-safe message for the first failure of the round, or null. */
  error: string | null
  /**
   * Time of the last fully successful round (no push, pull or storage fault).
   * A failed round keeps the previous value: it reports the last actual success,
   * not the last attempt.
   */
  lastSyncedAt: string | null
  /**
   * Consultation time for the next due pending mutation, or null when nothing
   * is pending. Failed rows never produce a next attempt.
   */
  nextAttemptAt: number | null
}

export type SyncEvent =
  | { type: 'syncing'; mutationId: string }
  | { type: 'settled'; report: SyncReport }

export interface SyncEngine {
  /**
   * Runs one round. Concurrent callers share the same in-flight promise; a
   * call made while a round is in flight never starts a second round.
   */
  sync(): Promise<SyncReport>
  /**
   * Resets one mutation (failed or waiting out a backoff) and runs a round
   * after any active round settles. Concurrent retries are deduplicated and
   * share one follow-up round; if another caller takes the single-flight gate
   * first, the follow-up joins that round instead of overlapping it.
   */
  retry(mutationId: string): Promise<SyncReport>
  /**
   * Global manual retry: resets every outstanding outbox mutation (pending and
   * failed), then runs a round. Ordinary `sync()` still honours due times.
   */
  retryAll(): Promise<SyncReport>
}

export interface SyncEngineDependencies {
  store: SyncStore
  transport: SyncTransport
  clock?: () => number
  onEvent?: (event: SyncEvent) => void
}

/**
 * Result of writing a failed push into the store. `already-settled` means a
 * concurrent tab acknowledged and removed the row; it is not a fault.
 */
type PersistFailureOutcome =
  | { kind: 'persisted' }
  | { kind: 'already-settled' }
  | { kind: 'storage-fault' }

function delayForAttempt(attempts: number): number {
  return RETRY_DELAYS_MS[Math.min(attempts, MAX_ATTEMPTS - 1) - 1]!
}

/**
 * Creates the single-flight sync engine. A round pushes due work in queue
 * order, commits each ACK in its own local transaction, then pulls remote
 * posts. Local data is only removed after a matching server acknowledgement;
 * transport and storage faults become report fields, never rejected promises.
 */
export function createSyncEngine({
  store,
  transport,
  clock = Date.now,
  onEvent,
}: SyncEngineDependencies): SyncEngine {
  let active: Promise<SyncReport> | null = null
  let queuedResets = new Set<string>()
  let resetAllQueued = false
  let queuedFollowUp: Promise<SyncReport> | null = null
  let lastSyncedAt: string | null = null

  function now(): number {
    const value = clock()
    return Number.isFinite(value) ? value : Date.now()
  }

  function emit(event: SyncEvent): void {
    if (onEvent === undefined) {
      return
    }
    try {
      onEvent(event)
    } catch {
      // An observer (React state, logging) must never break a sync round.
    }
  }

  function drainResets(): { ids: string[]; all: boolean } {
    const ids = [...queuedResets]
    queuedResets = new Set()
    const all = resetAllQueued
    resetAllQueued = false
    return { ids, all }
  }

  function startRound(): Promise<SyncReport> {
    const { ids, all } = drainResets()
    const round = runRound(ids, all)
    active = round
    const clear = (): void => {
      if (active === round) {
        active = null
      }
    }
    round.then(clear, clear)
    return round
  }

  /**
   * Single entry to a round. The queued follow-up reserves the next round, so
   * any caller arriving between a round settling and the follow-up callback
   * running joins that reserved round instead of starting a rival one or
   * leaving a reset without a round that will drain it.
   */
  function runOrJoin(): Promise<SyncReport> {
    return active ?? queuedFollowUp ?? startRound()
  }

  function scheduleFollowUp(): Promise<SyncReport> {
    if (queuedFollowUp === null) {
      // `active` is non-null: callers only schedule after observing a round.
      const completed = active as Promise<SyncReport>
      const next = (): Promise<SyncReport> => {
        queuedFollowUp = null
        // Another caller (a sync chained on the same round, a retry timer) may
        // take the gate while this callback waits in the microtask queue. Join
        // that round rather than start a second one; it began after our reset
        // was queued, so it already drained it.
        return runOrJoin()
      }
      queuedFollowUp = completed.then(next, next)
    }
    return queuedFollowUp
  }

  async function persistFailure(
    item: QueuedPost,
    message: string,
    at: number,
  ): Promise<PersistFailureOutcome> {
    const attempts = item.attempts + 1
    const final = attempts >= MAX_ATTEMPTS
    const nextAttemptAt = final ? at + TERMINAL_RETRY_MS : at + delayForAttempt(attempts)
    try {
      await store.markFailed(item.mutationId, message, attempts, nextAttemptAt, final)
      return { kind: 'persisted' }
    } catch (error) {
      if (error instanceof SyncStoreFailure && error.code === 'not-queued') {
        // Another tab acknowledged this mutation and removed the outbox row
        // before our failure write landed. The mutation is settled; this is not
        // a storage fault and must not abort the rest of the round.
        return { kind: 'already-settled' }
      }
      return { kind: 'storage-fault' }
    }
  }

  async function pushDue(
    report: { pushed: number; failed: number; pulled: number },
    errors: { first: string | null; storeFault: string | null },
    pull: { failed: boolean },
  ): Promise<void> {
    let due: QueuedPost[]
    try {
      due = await store.listDueOutbox(now())
    } catch {
      errors.storeFault = SYNC_ERROR_MESSAGES.storage
      return
    }

    for (const item of due) {
      if (errors.storeFault !== null) {
        // A local ACK could not be committed: stop touching storage and leave
        // every remaining row queued for an idempotent retry.
        return
      }

      emit({ type: 'syncing', mutationId: item.mutationId })

      let result: RepositoryResult<Post>
      try {
        result = await transport.pushPost(item.post)
      } catch {
        result = {
          ok: false,
          error: { kind: 'unavailable', message: SYNC_ERROR_MESSAGES.network },
        }
      }

      if (result.ok && result.value.mutationId !== item.mutationId) {
        const outcome = await persistFailure(item, SYNC_ERROR_MESSAGES.ackMismatch, now())
        if (outcome.kind === 'already-settled') {
          // Another tab settled the mutation while this push was failing; the
          // round keeps going instead of surfacing a storage fault.
          report.pushed += 1
          continue
        }
        report.failed += 1
        errors.first ??= SYNC_ERROR_MESSAGES.ackMismatch
        if (outcome.kind === 'storage-fault') {
          errors.storeFault = SYNC_ERROR_MESSAGES.storage
        }
        continue
      }

      if (result.ok) {
        try {
          await store.markSynced(item.mutationId, result.value)
          report.pushed += 1
        } catch (error) {
          if (error instanceof SyncStoreFailure && error.code === 'not-queued') {
            // Another tab already committed this ACK and removed the outbox
            // row. The server acknowledged the mutation, so it is settled.
            report.pushed += 1
            continue
          }
          // The ACK arrived but local storage could not commit it. Keep the
          // queued row; this is a storage fault, not a failed remote push.
          errors.storeFault = SYNC_ERROR_MESSAGES.storage
          return
        }
        continue
      }

      const outcome = await persistFailure(item, result.error.message, now())
      if (outcome.kind === 'already-settled') {
        // Another tab acknowledged the mutation and removed the outbox row
        // before this failure write landed: nothing remains to retry, and the
        // rest of the queue still gets its chance in this round.
        report.pushed += 1
        continue
      }
      report.failed += 1
      if (outcome.kind === 'storage-fault') {
        errors.first ??= SYNC_ERROR_MESSAGES.storage
        errors.storeFault = SYNC_ERROR_MESSAGES.storage
        return
      }
      errors.first ??= result.error.message
    }

    // Pull even when some pushes failed: reading remote work is independent of
    // sending local work. It is skipped only when local storage is unusable.
    if (errors.storeFault !== null) {
      pull.failed = true
      return
    }

    try {
      const pulled = await transport.pullPosts()
      if (!pulled.ok) {
        pull.failed = true
        errors.first ??= pulled.error.message
        return
      }
      try {
        await store.upsertRemotePosts(pulled.value)
      } catch {
        errors.storeFault = SYNC_ERROR_MESSAGES.storage
        return
      }
      report.pulled = pulled.value.length
    } catch {
      pull.failed = true
      errors.first ??= SYNC_ERROR_MESSAGES.network
    }
  }

  async function executeRound(resetIds: readonly string[], resetAll: boolean): Promise<SyncReport> {
    const report = { pushed: 0, failed: 0, pulled: 0 }
    const errors: { first: string | null; storeFault: string | null } = {
      first: null,
      storeFault: null,
    }
    const pull = { failed: false }

    const targets = new Set(resetIds)
    if (resetAll) {
      try {
        for (const id of await store.listQueuedMutationIds()) {
          targets.add(id)
        }
      } catch {
        errors.storeFault = SYNC_ERROR_MESSAGES.storage
      }
    }

    if (errors.storeFault === null) {
      for (const mutationId of targets) {
        try {
          await store.resetForRetry(mutationId)
        } catch (error) {
          if (error instanceof SyncStoreFailure) {
            // Already acknowledged elsewhere (or never queued): the row is
            // settled, nothing to retry. This is not an error worth surfacing.
            continue
          }
          errors.storeFault = SYNC_ERROR_MESSAGES.storage
          break
        }
      }
    }

    if (errors.storeFault === null) {
      await pushDue(report, errors, pull)
    }

    // Read the next due time before declaring success: a storage read failure
    // in settlement is still a failed round, even if push and pull worked.
    let nextAttemptAt: number | null = null
    if (errors.storeFault === null) {
      try {
        nextAttemptAt = await store.getNextPendingAttemptAt()
      } catch {
        errors.storeFault = SYNC_ERROR_MESSAGES.storage
      }
    }

    const completed =
      errors.storeFault === null && report.failed === 0 && !pull.failed
    if (completed) {
      lastSyncedAt = new Date(now()).toISOString()
    }

    const settled: SyncReport = {
      pushed: report.pushed,
      failed: report.failed,
      pulled: report.pulled,
      error: errors.storeFault ?? errors.first,
      lastSyncedAt,
      // A storage fault returns null so callers do not arm a busy timer
      // against a database that cannot answer. Restart/online/manual retry
      // will try again.
      nextAttemptAt: errors.storeFault === null ? nextAttemptAt : null,
    }
    emit({ type: 'settled', report: settled })
    return settled
  }

  async function runRound(resetIds: readonly string[], resetAll: boolean): Promise<SyncReport> {
    try {
      return await executeRound(resetIds, resetAll)
    } catch {
      // Defensive boundary: the engine never rejects for transport or storage
      // faults, so hook cleanup cannot see an unhandled rejection.
      const settled: SyncReport = {
        pushed: 0,
        failed: 0,
        pulled: 0,
        error: SYNC_ERROR_MESSAGES.unexpected,
        lastSyncedAt,
        nextAttemptAt: null,
      }
      emit({ type: 'settled', report: settled })
      return settled
    }
  }

  return {
    sync(): Promise<SyncReport> {
      return runOrJoin()
    },

    retry(mutationId: string): Promise<SyncReport> {
      queuedResets.add(mutationId)
      if (active !== null) {
        return scheduleFollowUp()
      }
      return runOrJoin()
    },

    retryAll(): Promise<SyncReport> {
      resetAllQueued = true
      if (active !== null) {
        return scheduleFollowUp()
      }
      return runOrJoin()
    },
  }
}
