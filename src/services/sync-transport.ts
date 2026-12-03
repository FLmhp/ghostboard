import type { RepositoryResult } from '../db/repositories/post-repository'
import type { Post } from '../types/post'

/**
 * The only network boundary the sync engine knows about. Implementations must
 * never mutate local state to report success: a successful result is a real
 * server acknowledgement.
 */
export interface SyncTransport {
  pushPost(post: Post): Promise<RepositoryResult<Post>>
  pullPosts(): Promise<RepositoryResult<Post[]>>
}
