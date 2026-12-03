# Design: Offline-first posting

## Local repository

`GhostboardDatabase` version 1 uses `boards: '&id, slug'`, `posts: '&mutationId, boardId, clientCreatedAt, syncStatus'`, `outbox: '&mutationId, queuedAt, nextAttemptAt'`, and `meta: '&key'`. An outbox row stores `mutationId`, `queuedAt`, `attempts`, `nextAttemptAt` and optional `lastError`. `initializeDatabase` checks and writes the `seedVersion` marker in the same transaction as all five boards and the sample posts. Each repository lazily shares that initialization among its operations; it can retry an initialization failure.

`createDexieRepository` implements `PostRepository`, the `SyncStore` contract and `listRecentPosts(limit)`. Board order remains Announcements, Campus, Events, General, Help. On create, revalidate input and verify the board inside the `boards`/`posts`/`outbox` transaction. Put a `GUEST` post with empty tags, `local-demo` origin and `pending` status, then an outbox entry with the same UUID, zero attempts and a zero next-attempt time. Failures reject the entire transaction. Repository list/create errors are typed and user-safe.

The sync store reads due pending entries with the associated posts, orders by queue time, and counts pending/failed posts via the status index. Acknowledgement atomically updates the acknowledged post to synced and removes its outbox entry. Failure atomically stores its error and due time without dropping either row. Explicit retry clears failure, resets attempts and makes the item due. Pull preserves a locally created row's origin and never replaces a pending or failed row. Both repository and store operations use the same database instance.

## Composition and worker

The app chooses Dexie unless the build explicitly selects the mock repository. Only a mock build can bind the existing query-gated test hooks. The app receives local counts from the Dexie repository rather than querying IndexedDB in a component. Post list refreshes keep the current board and discard superseded responses; a background refresh must not hide the current feed or discard newly committed posts.

VitePWA generates the standalone manifest and auto-updating worker. The worker precaches the shell and local assets with a base-aware navigation fallback, has no runtime cache for API calls, and is registered only in a standard production build. The worker claims the initial page when it activates. Browser contexts isolate storage, and the offline test waits for an active controller before disabling the network.
