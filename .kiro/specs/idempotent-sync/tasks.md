# Implementation plan: Idempotent sync

- [x] 1. Provision a new Supabase project, configure anonymous sign-in, and keep credentials outside source control.
- [x] 2. Create the migration, RLS, bounded `sync_post` acknowledgement and atomic `claim_digest_slot`. Apply to the authorized project.
- [x] 3. Add the authenticated transport, Dexie-backed single-flight engine, retry scheduler and UI states. Keep local creation independent of sync.
- [x] 4. Verify unit/property invariants, two live five-call batches and offline-to-SYNCED recovery with one stored server row.
