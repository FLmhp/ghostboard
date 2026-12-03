# Requirements: Offline-first posting

## 1. Durable local data

- A standard build uses the `ghostboard` Dexie database with `boards`, `posts`, `outbox`, and `meta`. The outbox has a unique `mutationId` and indexes on `queuedAt` and `nextAttemptAt`.
- The first successful open seeds the five fixed boards and 15–25 sample posts idempotently. Samples are marked as sample data with `syncStatus: null`; seeds never enter the outbox.
- Submitting a valid post first commits the post and its outbox entry in a single transaction. It gives the post a stable UUID and a pending state. Failed transactions must leave neither a partial post nor an orphaned outbox entry.
- A post created offline survives reload and remains pending. A failed storage operation retains the draft and shows a usable error instead of implying the post was stored. No network dependency is allowed in the local write.

## 2. Offline application shell

- The standard production build serves a standalone PWA manifest and local 192px/512px icons. Once the service worker controls a successfully loaded page, an offline reload opens the app from the precache.
- The worker precaches application assets only; posting and server mutations are never cached. Test builds keep the in-memory repository and do not install the worker.

## 3. Transparent UI

- The browser's online/offline indicator does not assert server reachability. Without a sync backend the bar explicitly says posts are stored on this device and are not sent to a server. The test build continues to describe its in-memory behavior.
- The feed distinguishes sample data, locally created posts and posts from the server; badges convey the effective sync status without relying on color. Failed posts offer an accessible Retry only when synchronization is enabled.
- The offline feature does not claim that a pending operation has been sent. The storage API supports acknowledgement, failure, explicit retry and pulling remote rows for the sync feature without overwriting unsent local content.

## 4. Regression and acceptance

- Verify seed idempotence, fixed board order, transaction rollback, invalid and unknown-board submissions, and persistence across a database reopen in unit/property tests.
- In the real production preview, load once online, wait for service worker control, go offline, reload, create a post, reload again and observe the same post still marked PENDING.
- All three existing shell Playwright profiles continue to pass their applicable UI and test-hook checks.
