---
inclusion: always
---

# GhostBoard Architecture Steering

## Installed stack (source of truth: package.json and node_modules)
React 19.3.1, TypeScript 6.0.3, Vite 8.4.1, `@vitejs/plugin-react` ^6.3.0, Dexie 4.4.7, `@supabase/supabase-js` 2.120.0, Zod 4.6.7, `vite-plugin-pwa` 2.0.0, Vitest 5.1.2, fast-check 4.11.0, `@playwright/test` 1.65.2, ESLint 10, Prettier 3, lucide-react.
Not installed: Tailwind CSS (the plan lists it; do not assume it, ask before adding). Verify APIs against installed versions, not older tutorials.

## Responsibilities
| Component | Responsibility | Must not |
|---|---|---|
| React + TypeScript (`src/`) | Render UI, handle user input, show sync state | Talk to IndexedDB or Supabase directly from components |
| Vite | Dev server, build, env injection (`VITE_*` only), PWA plugin host | Inline secrets |
| Dexie / IndexedDB (`src/db/`) | Durable local store: `posts`, `outbox`, `meta`; repositories expose typed operations | Hold UI logic |
| Service Worker / PWA (`vite-plugin-pwa`) | Cache the app shell and static assets; offline start | Cache POSTs or let stale API responses overwrite fresh data |
| Persistent Outbox | Durable queue of unsent mutations (`mutationId`, `queuedAt`, `attempts`, `nextAttemptAt`, `lastError`) | Drop an item without server ACK |
| Sync engine (`src/services/sync-engine.ts`) | Drain the Outbox, reconcile duplicates, backoff, update post status | Run concurrent loops in one browser context |
| Supabase PostgreSQL + Auth | Source of truth for shared posts; RLS; unique constraint on `posts.mutation_id`; anonymous auth session | Trust client-supplied identity or timestamps beyond validation |
| Supabase Edge Functions (`supabase/functions/`) | Server-side logic needing secrets, e.g. `digest-posts` | Expose secrets in responses |
| AI Community Digest (P1) | On-demand summary of the latest 30-50 posts, structured JSON, generated-at time, source post IDs | Block posting or sync; invent facts |

Layering: UI components -> feature hooks/logic (`src/features/*`) -> services (`src/services/*`) -> repositories (`src/db/repositories/*`) / Supabase client (`src/lib/`).

## Invariants (never violate)
1. **Local-first writes.** Write to IndexedDB first, render immediately, then request sync. Never wait for the network to show a new post.
2. **Atomic post + Outbox.** Insert the LocalPost (`pending`) and the OutboxItem in one Dexie transaction. Both persist or neither does.
3. **Stable mutation IDs.** Generate one UUID `mutationId` per post on the client at creation. Every retry reuses it. Never regenerate.
4. **Server-side idempotency.** `posts.mutation_id` is the primary key (or unique). A duplicate insert must not create a second row.
5. **Explicit acknowledgement.** Delete an Outbox item and mark Synced only after a confirmed insert or a confirmed existing server row for that `mutationId`. "Request sent" is not success.
6. **Bounded retry with backoff.** Retry after 5s, 15s, 45s, and 2m, with a 5m delay ceiling. The fifth failed attempt is terminal: mark `failed`, keep the data, and allow manual Retry. Store `lastError`.
7. **No silent data loss.** Failures, quota errors, and validation errors surface in state/UI. Never swallow errors or delete local posts on failure.
8. **Append-only posts (MVP).** Create only. No edit, delete, or conflict resolution.

## Sync rules
- Triggers: app start, `online` event, `visibilitychange` to visible, manual Retry. Background Sync is an optional enhancement only.
- `navigator.onLine` is a hint; the actual request result decides.
- An in-process lock prevents concurrent `syncOutbox()` runs.
- Process due items in `queuedAt` order.
- On a duplicate response, query the server for that `mutationId`; if it exists, treat as ACK.

## Data model
Local: `LocalPost { mutationId, boardId, authorLabel, content, clientCreatedAt, syncStatus: pending|synced|failed, lastError? }`, `OutboxItem`, `AppMeta`. Indexes: posts `&mutationId, boardId, clientCreatedAt, syncStatus`; outbox `&mutationId, queuedAt, nextAttemptAt`; meta `&key`.
Server: `boards` and `posts` with RLS, defined in `supabase/migrations/`. Schema changes are migrations, never manual-only edits.

## AI Digest rules
Edge Function holds the LLM key. Validate input and output with Zod. Cap input count and total text length. Handle timeout, rate limit, malformed JSON, provider error. A local rule-based fallback must be labeled "Local fallback".
