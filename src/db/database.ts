import Dexie, { type Table } from 'dexie'

import type { Board } from '../types/board'
import type { Post } from '../types/post'

export interface OutboxItem {
  mutationId: string
  queuedAt: number
  attempts: number
  nextAttemptAt: number
  lastError?: string
}

export interface MetaEntry {
  key: string
  value: string
}

export const DATABASE_NAME = 'ghostboard'

export class GhostboardDatabase extends Dexie {
  boards!: Table<Board, string>
  posts!: Table<Post, string>
  outbox!: Table<OutboxItem, string>
  meta!: Table<MetaEntry, string>

  constructor(name = DATABASE_NAME) {
    super(name)
    this.version(1).stores({
      boards: '&id, slug',
      posts: '&mutationId, boardId, clientCreatedAt, syncStatus',
      outbox: '&mutationId, queuedAt, nextAttemptAt',
      meta: '&key',
    })
  }
}
