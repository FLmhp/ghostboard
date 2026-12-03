import type { Post } from '../../types/post'

/**
 * Newest first by parsed epoch milliseconds, ties broken by mutationId in
 * UTF-16 code-unit order. Never a string comparison of the timestamp and never
 * localeCompare. Does not mutate the input.
 */
export function sortPosts(posts: readonly Post[]): Post[] {
  return [...posts].sort((left, right) => {
    const difference = Date.parse(right.clientCreatedAt) - Date.parse(left.clientCreatedAt)
    if (difference !== 0) {
      return difference
    }
    if (left.mutationId < right.mutationId) {
      return -1
    }
    if (left.mutationId > right.mutationId) {
      return 1
    }
    return 0
  })
}
