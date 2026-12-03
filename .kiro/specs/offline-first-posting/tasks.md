# Implementation plan: Offline-first posting

- [x] 1. Define the Dexie schema, atomic seed initialization and local repository, including the sync-store transitions. Verify with fake IndexedDB unit tests and a generated-input persistence/rollback property.
- [x] 2. Make Dexie the production repository. Keep the mocked failure/delay and StrictMode profiles working; show honest storage and post-status text and keep the feed current on refresh.
- [x] 3. Generate the manifest and service worker and install local icons. Register only in the standard production build.
- [x] 4. Run unit/property tests and the normal-build browser profile, then the mock browser profiles. Verify offline startup and PENDING persistence through two offline reloads.
