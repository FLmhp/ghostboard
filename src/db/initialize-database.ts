import type { GhostboardDatabase } from './database'
import { seedBoards, seedPosts } from './repositories/seed-data'

/**
 * Bumping this value re-runs the idempotent seed on the next open. The whole
 * seed is one transaction: a failure rolls boards, posts and seedVersion back,
 * so the next repository call retries from a clean slate.
 */
export const SEED_VERSION = '1'

export async function initializeDatabase(db: GhostboardDatabase): Promise<void> {
  await db.transaction('rw', db.boards, db.posts, db.meta, async () => {
    const current = await db.meta.get('seedVersion')
    if (current?.value === SEED_VERSION) {
      return
    }

    await db.boards.bulkPut(seedBoards)
    await db.posts.bulkPut(seedPosts)
    await db.meta.put({ key: 'seedVersion', value: SEED_VERSION })
  })
}
