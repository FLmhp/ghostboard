---
inclusion: always
---

# GhostBoard Testing Strategy

## Tools and layout
- **Vitest** (5.x) for unit tests: `tests/unit/`.
- **fast-check** (4.x) for property-based tests: `tests/properties/`.
- **Playwright** (`@playwright/test`) for browser E2E: `tests/e2e/`.
- Current `package.json` scripts: `dev`, `build`, `lint`, `preview`. Test scripts (`typecheck`, `test`, `test:properties`, `test:e2e`, `check`) and Vitest/Playwright config do not exist yet. Add them in the spec task that first needs them, matching the plan in `docs/ghostboard-kiroween-plan.md` section 5.10.
- IndexedDB in unit tests needs a fake (for example `fake-indexeddb`). It is not installed; ask before adding.

## What to test where
| Layer | Focus |
|---|---|
| Unit | validators (empty, whitespace, over 2000 chars, bad board ID); repositories (insert, read, transaction rollback); sync engine (success, failure, duplicate, backoff, concurrency lock); digest client (valid JSON, error, timeout, schema mismatch); status UI |
| Property | Invariants over generated inputs and failure sequences |
| E2E | Real browser flows with offline/online toggling |

Core logic (validators, repositories, sync engine) must have tests before a task is considered done.

## Critical scenarios (must be covered)
1. **Offline post persistence after reload:** offline post still visible and Pending after reload.
2. **Atomic post + Outbox writes:** an induced failure leaves neither or both; never one.
3. **Stable mutation IDs across retries:** same `mutationId` on every attempt.
4. **Duplicate submission handling:** repeated submit or retry yields one server row and one local post.
5. **Network failure recovery:** failed request keeps the Outbox item, increments attempts, records `lastError`, applies backoff.
6. **Server acknowledgement handling:** Outbox item deleted only after confirmed ACK or confirmed existing row; "sent without response" is not success.
7. **Eventual synchronization:** after connectivity returns, every pending mutation reaches Synced exactly once and the Outbox empties.

## Property targets (fast-check)
- Idempotency: any number of submissions of one `mutationId` leaves exactly one server record.
- Persistence: any valid post survives a reload (re-open DB) intact.
- Outbox safety: an item is removed only after ACK or confirmed existing row; failures never lose items.
- Eventual sync: for any set of valid Outbox items and any finite failure sequence followed by recovery, all end Synced with no duplicates.
- Pure ID-reuse checks are not enough; back them with repository/API-level tests against the real idempotency path.

## E2E scenarios (minimum)
- A: online load, go offline, create post, reload, post visible and Pending.
- B: with a Pending post, restore network, post becomes Synced, exactly one matching server record, Outbox empty.
- Use Playwright `context.setOffline()` and a real preview build (`npm run build` then `npm run preview`) so the Service Worker is active.

## Rules of honesty
- **Never report a test as passing without executing it.** Quote the command and its real result.
- **Never remove, weaken, skip, or comment out failing assertions to get green.** Fix the defect or report it.
- If a test cannot run (missing browser, no Supabase), say "NOT VERIFIED" with the reason.
- Do not mock away the logic under test. Mock only external boundaries (network, clock, randomness).
- Tests must fail if the covered behavior is reverted.
- Before finishing a change, run lint, typecheck, build, and relevant tests (`npm run lint`, `npm run build`, plus test scripts once they exist).
