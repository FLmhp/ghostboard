import type { Post } from '../../types/post'

/** Returns every Post whose boardId equals the given id, and no other Post. */
export function filterPostsByBoard(posts: readonly Post[], boardId: string): Post[] {
  return posts.filter((post) => post.boardId === boardId)
}
