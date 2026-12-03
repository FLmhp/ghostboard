export type SyncStatus = 'pending' | 'syncing' | 'synced' | 'failed';
// NOTE: 'syncing' is a transient, in-memory-only value. A future Dexie-backed
// repository must never persist it; it persists only 'pending' | 'synced' | 'failed'.
// The sync engine maps an in-flight item to 'syncing' without persisting it.
