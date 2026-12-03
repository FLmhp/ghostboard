# Design: Idempotent sync

## Hosted boundary

The migration creates `public.boards`, `public.posts`, and private-data table `public.digest_slots` with RLS. The server seeds the five fixed board IDs but does not insert sample posts. Feed reads expose `mutation_id`, `board_id`, `author_label`, `title`, `content`, `tags`, `client_created_at` and `server_created_at`; `author_id` is internal. Index recent posts by timestamp and ID. `sync_post` runs as a fixed-search-path security definer after resolving `auth.uid()`. It validates trimmed Unicode text and bounds tags, accepts the GUEST label, inserts with `ON CONFLICT DO NOTHING`, and returns only public fields of the idempotently matched row. It rejects payload/owner mismatches with a user-safe validation error. `claim_digest_slot` uses an atomic conditional upsert keyed by user; two concurrent callers cannot both claim one 30s allowance. RPC execution is granted to `authenticated`, not `anon` or `public`.

`supabase-client.ts` configures a browser client only when the project's URL and public key exist. Reuse the SDK's stored session, and share concurrent anonymous sign-ins. `SyncTransport` returns `RepositoryResult<Post>` on `pushPost` and `RepositoryResult<Post[]>` on `pullPosts`. Normalize valid server timestamps to ISO and map known SQL errors to safe application errors. Push acknowledges the requested mutation ID only after decoding the server row. Pull selects bounded public fields, never `*`.

## Outbox coordination

The engine receives a `SyncStore`, transport, clock and event sink. `sync()` shares the same in-flight promise for concurrent callers. `retry(id)`/`retryAll()` enqueue reset work and run it serially with network rounds. Select due pending work, send in queue order, commit valid ACKs and persist failures, then pull without overwriting unsent rows. Return counts, a safe error if any, the actual success timestamp if fully successful, and the next pending due time for scheduling. Never increment attempts because a local acknowledgement could not be stored after receiving an ACK: keep that entry for idempotent retry. A storage fault is not an ACK.

The same Dexie instance serves posts, store transitions, pending/failed counts and status observers. The next pending due timestamp excludes failed items. Per-post retry resets that item, and global retry resets all outstanding items, including pending items in backoff. The app hook starts/restarts rounds on the listed events, clears timers/listeners on cleanup, and advances a refresh token after settlement without blocking local creation. The UI differentiates SYNCING (in-flight) from PENDING (durable), renders failed-post and global retry actions only if transport exists, and displays actionable auth or network messages without server internals.

## Verification

Unit and property tests use deterministic transport/clock boundaries. The regular browser profiles are local and never use the hosted project by accident; the hosted recovery case is explicit and fails clearly if credentials are unavailable. For live idempotency, start one real anonymous session, submit the same mutation in two groups of five, and query exact count after each group. Hosted recovery uses a fresh browser context and checks durable PENDING before online SYNCED.
