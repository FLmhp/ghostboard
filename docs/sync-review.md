# Sync review: `sync-engine` and Dexie repository

**Reviewed:** `src/services/sync-engine.ts`, `src/db/repositories/dexie-repository.ts`, plus `src/db/repositories/sync-store.ts`, `src/db/database.ts`, `tests/unit/sync-engine.test.ts`, `tests/properties/sync-eventual.property.test.ts`. A second pass read `src/lib/supabase-client.ts`, `src/services/supabase-sync-transport.ts`, and `supabase/migrations/20261204090000_init.sql`.

**Tool:** Kiro CLI 3.8.1, workspace agent `sync-reviewer` (`.kiro/agents/sync-reviewer.json`), V2 engine, read-only tools (`fs_read`, `grep`, `glob`), non-interactive.

**Date:** 2026-12-04.

**Method:** the agent produced the findings below through actual `kiro-cli chat` runs; the operator then re-read every cited file and accepted or qualified each one. No application, sync, test, or configuration source was edited by the review. Logs are gitignored: `logs/kiro-sync-review.log`, `logs/kiro-sync-review-auth.log`.

## 1. Commands actually run

```bash
env -u CI kiro-cli --version                                                   # kiro-cli 3.8.1
env -u CI kiro-cli agent create sync-reviewer --directory .kiro/agents         # wrote .kiro/agents/sync-reviewer.json
env -u CI kiro-cli agent validate --path .kiro/agents/sync-reviewer.json       # exit 0, no output
env -u CI kiro-cli agent list                                                  # sync-reviewer listed as Workspace
env -u CI kiro-cli chat --agent sync-reviewer --v2 --no-interactive \
  --trust-tools=fs_read,grep,glob "$(cat logs/sync-review-prompt.txt)" \
  > logs/kiro-sync-review.log 2>&1                                             # exit 0
env -u CI kiro-cli chat --agent sync-reviewer --v2 --no-interactive \
  --trust-tools=fs_read,grep,glob "$(cat logs/sync-review-auth-prompt.txt)" \
  > logs/kiro-sync-review-auth.log 2>&1                                        # exit 0
```

The generated config was edited to keep the approved scope only: tools `fs_read`, `grep`, `glob`; `allowedTools` the same three; `includeMcpJson: false`; no `mcpServers`; one `fs_read` permission rule for `./**`; a prompt that limits the review to data loss, duplicate `mutationId`, ACK handling, retry/backoff, races, and missing regression tests. No shell, write, or network tool is available to the agent.

`agent validate` accepts the file (exit 0). Its limit: it checks JSON validity and file presence only. A config with `"tools": ["not_a_tool"]` also exits 0; malformed JSON exits 1 with `Json supplied at ... is invalid`; a missing path exits 1 with an I/O error.

**First attempt, disclosed:** the first chat run was started with an empty prompt because the prompt file had been written to a `/tmp` path that does not exist on this host. The agent therefore chose its own file set. Its output is preserved at `logs/kiro-sync-review-mixed.log` (interleaved with the first scoped run) and is **not** the source of the findings below; the two scoped reruns above are.

## 2. Findings as reviewed

Severities are the agent's, qualified by operator verification of the cited code.

### S1. Blocking: a rotated anonymous session turns an accepted post into a terminal FAILED

- **Where:** `src/lib/supabase-client.ts:169-197` (`resolveAnonymousSession`), with `supabase/migrations/20261204090000_init.sql:231-240` and `src/services/sync-engine.ts:147-158`.
- **Evidence:** `session = refreshed.error === null ? refreshed.data.session : null` (`:176`) followed by `client.auth.signInAnonymously()` (`:183`). The server compares `v_existing.author_id is distinct from v_author_id` and raises `22023` "mutation id already used with a different payload" (`:231`, `:238`). `persistFailure` treats any failed push as an ordinary failure and counts to 5.
- **Scenario:** a push lands and the response is lost; the access token is near expiry; `refreshSession()` fails transiently; the next attempt signs in as a new `auth.uid()`; the same `mutationId` now returns `22023`, which the transport maps to `INVALID_PAYLOAD`. After five attempts the post is terminal `failed`, and manual Retry repeats the same error. The server row exists; the local row is never marked synced and is not reconciled by the pull (the pull only calls `store.upsertRemotePosts`).
- **Operator verification:** confirmed in the cited lines. Not exercised by any test; `tests/integration/idempotency.test.ts` covers an owner conflict on the server, not a rotated client identity.

### S2. Major: `sync()` can start a round while a queued follow-up also starts one

- **Where:** `src/services/sync-engine.ts:121-145` (`startRound`, `scheduleFollowUp`) and `:351-355` (`sync`).
- **Evidence:** `startRound` registers `round.then(clear, clear)` before `scheduleFollowUp` registers `completed.then(next, next)`; `next` calls `startRound()` unconditionally and overwrites `active`. `sync()` checks only `if (active !== null)`, never `queuedFollowUp`.
- **Scenario:** `const a = engine.sync()`; a continuation awaits `a`; `engine.retry(id)` is called while the round is active and registers the follow-up; the round settles, so `clear` runs first and the continuation runs before `next`. That continuation calls `sync()`, sees `active === null`, and starts round B; `next` then starts round C over it. Two rounds push the same row concurrently.
- **Operator verification:** confirmed. It violates the documented single-flight contract (`sync()` "never starts a second round"), but loses no data: the server is idempotent and the duplicate `markSynced`/`markFailed` lands on the `not-queued` branch. Not reachable from the current UI: `src/features/sync/use-sync.ts:51-55` only calls `void engine.sync()` / `void engine.retry()` and never awaits a round before another call.

### S3. Minor: the failure path reports a lost ACK as a storage fault

- **Where:** `src/services/sync-engine.ts:147-161` (`persistFailure`) against `src/db/repositories/dexie-repository.ts:274-301` (`markFailed`).
- **Evidence:** `markFailed` calls `requireQueued`, which throws `not-queued` when another tab already removed the outbox row. `persistFailure` has a bare `catch { return SYNC_ERROR_MESSAGES.storage }`, so `not-queued` becomes a storage fault that aborts the remaining push loop and skips the pull. The `markSynced` path handles `not-queued` explicitly (`:210`); the failure path does not.
- **Scenario:** tab A's push times out; tab B ACKs the same mutation and deletes the outbox row; tab A's `markFailed` throws `not-queued` and the round reports "Local storage could not be updated" and returns `nextAttemptAt: null`. No data loss.

### S4. Minor: the fifth delay value is a ceiling, never a scheduled delay

- **Where:** `src/services/sync-engine.ts:75-77` (`delayForAttempt`), `:152-154`.
- **Evidence:** `final = attempts >= MAX_ATTEMPTS` (5) makes the fifth failure terminal, so non-final attempts are 1-4 and `RETRY_DELAYS_MS[4]` (300000) is never scheduled; `Math.min(attempts, MAX_ATTEMPTS - 1)` caps at index 3.
- **Disposition:** approved contract. Terminal after the fifth failure stays; the 5-minute entry is the maximum delay ceiling, not a permitted sixth attempt. Any wording that implies a fifth retry is wrong.

### S5. Minor: the backoff test is pinned to the production constant

- **Where:** `tests/unit/sync-engine.test.ts`, the "applies 5s, 15s, 45s and 2m delays" case.
- **Evidence:** the expectation is computed as `RETRY_DELAYS_MS[attempt - 1]`, so editing the literals keeps the test green; the 5-minute entry is never asserted.

### S6. Pull-overwrite guard falls outside the reviewed engine tests

- **Where:** `tests/unit/sync-engine.test.ts`, `tests/properties/sync-eventual.property.test.ts` against `src/db/repositories/dexie-repository.ts` `upsertRemotePosts`.
- **Evidence and scope:** the engine and property tests supplied no pulled rows. The existing Dexie repository suite already exercised collisions with a pending post, so this was not an untested production guard. Coverage was extended to failed posts and to outbox retention.

### S7. Minor: engine tests use `MemoryStore`, so Dexie guards are untested

- **Where:** same test files against `src/db/repositories/dexie-repository.ts`.
- **Evidence:** `MemoryStore` has no transactions. Removing `db.transaction(...)`, `requireQueued`, or `serverPost.mutationId !== mutationId` from `markSynced`, or the `syncStatus !== 'pending'` filter from `listDueOutbox`, would not fail these tests.

### S8. Minor: no interrupted-push / reload test

No test builds a new engine or database connection after a push with `markSynced` never run. The property test only runs sequential `await engine.sync()` calls and injects only `ok: false` push failures, so it cannot see overlapping rounds or a thrown transport error.

### S9. Minor: an orphaned outbox row is swallowed

- **Where:** `src/services/sync-engine.ts` `executeRound`.
- **Evidence:** `catch (error) { if (error instanceof SyncStoreFailure) continue }` also swallows `unknown-post`; an outbox row with no post is treated as settled and never surfaces. The row is kept, so nothing is lost.

### Examined and not reachable today

- `supabase-sync-transport.ts:213` compares the ACK `authorLabel` with the requested one, and the server always stores `'GUEST'`. Locally created posts are `authorLabel: 'GUEST'` (`dexie-repository.ts:62`); seed posts are not pushed because their `syncStatus` is `null`. So the comparison does not reject a real ACK today; it would if a non-GUEST label were ever queued.
- The same decoder compares tags exactly, while the server trims each tag; created posts have `tags: []` and the server returns `'{}'`, so this is equally unreachable today.

## 3. Invariants confirmed

- Outbox deletion only after a matching ACK: `markSynced` checks `serverPost.mutationId !== mutationId`, then `requireQueued`, then `posts.put` plus `outbox.delete` in one `db.transaction('rw', db.posts, db.outbox, …)`.
- Engine ACK mismatch routes to `persistFailure` and never calls `markSynced`; a unit test asserts no `markSynced` call.
- A `markSynced` storage error sets `storeFault` and returns with the row still queued; a unit test re-pushes with the same `mutationId`.
- Terminal rows are never due: `listDueOutbox` and `getNextPendingAttemptAt` both filter on `syncStatus !== 'pending'`; a unit test advances the clock past `TERMINAL_RETRY_MS`.
- Manual retry clears attempts, backoff, terminal status and `lastError` in one transaction; the property test would fail if attempts were retained.
- Concurrent `sync()` calls share one promise when the round is already active (`expect(second).toBe(first)`).
- `createPost` writes post and outbox in one transaction; a test rolls the post back when the outbox insert fails.
- A repeated `mutationId` under the same session returns the existing row (`on conflict on constraint posts_pkey do nothing` then a select).

## 4. Remediation status

The named Kiro agent completed a second read-only review of the patched auth, sync engine and Dexie paths and their three unit test files. It reported **no remaining major findings**. The reviewer did not run tests.

- **S1:** A failed session read or refresh no longer falls through to anonymous sign-up. The regressions include network errors, timeouts, HTTP 429, and reuse of the original user after recovery.
- **S2–S3:** A retry reserves the next round during the settlement gap. Tests cover simultaneous sync and a second retry in that gap, and a failure write after a separate tab has already acknowledged the post.
- **S4–S5:** The fifth failure stays terminal. Tests assert the four literal delays rather than importing the production schedule.
- **S6–S8:** Dexie keeps both pending and failed posts when a pull would overwrite them. A test aborts the ACK transaction at the outbox deletion, then reopens the database and verifies the original mutation remains pending and retryable.
- **S9:** The report concerns an orphaned row outside normal transactional writes. Cross-tab attempts remain best-effort; the server still deduplicates the mutation.

The host ran `npm run check` (285 unit and 26 property tests), both Playwright hosted scenarios and five hosted integration tests successfully. The browser scheduler does not auto-run a round while offline; an already-started request may still fail if connectivity drops. Revoking or clearing the anonymous session is not a recoverable sign-in.

## 5. Limits

- `kiro-cli agent validate` does not validate tool names (see §1).
- The hook `.kiro/hooks/lint-on-save.json` was not triggered: `PostFileSave` is an IDE file-save event, and the CLI cannot emit it. The action command was proved separately on a scratch file under `logs/hook-proof/`; that is not the IDE hook event (see §6).
- `mcp list` and `mcp status` list the Playwright registration from `.kiro/settings/mcp.json`; the CLI displays `Scope: default` even though it was added with `--scope workspace`. A separate stdio check of the configured command completed `initialize` and `tools/list` (25 tools including `browser_snapshot`). No browser tool was invoked by the Kiro reviewer.

## 6. Kiro hook evidence (`lint-on-save.json`)

`.kiro/hooks/lint-on-save.json` is the approved definition: `PostFileSave`, matcher `\\.(ts|tsx)$`, `npx eslint --fix`, timeout 120. `jq .` parses it.

Because the CLI cannot emit an IDE save event, the command was exercised in an isolated scratch directory, `logs/hook-proof/` (gitignored), with no application path in the command line:

```bash
npx eslint --fix logs/hook-proof/sample.ts
# exit 1: 1 error  no-useless-escape — this rule produced no autofix for the sample
npx eslint --fix --config logs/hook-proof/eslint.config.js logs/hook-proof/fixable.ts
# exit 0: rewrote `let counter = 0` to `const counter = 0`
```

The second command uses a scratch-only config to show `--fix` rewrites the targeted file; it is not the project config. The project command is `npx eslint --fix` with no path, so whether Kiro appends the saved file path is unverified; with no path ESLint scans the working directory.
