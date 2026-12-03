import type { Post } from '../../types/post'
import type { RepositoryResult } from '../../db/repositories/post-repository'

export interface Draft {
  title: string
  content: string
}

export type DraftMap = Readonly<Record<string, Draft>>

export const EMPTY_DRAFT: Draft = { title: '', content: '' }

export function getDraft(drafts: DraftMap, boardId: string): Draft {
  return drafts[boardId] ?? EMPTY_DRAFT
}

export function setDraft(drafts: DraftMap, boardId: string, draft: Draft): DraftMap {
  return { ...drafts, [boardId]: draft }
}

/**
 * Clears the board's draft only when the create succeeded. Any Repository_Error
 * leaves the map unchanged, so a failed post never loses the user's text.
 */
export function applyCreateResult(
  drafts: DraftMap,
  boardId: string,
  result: RepositoryResult<Post>,
): DraftMap {
  if (!result.ok) {
    return drafts
  }
  return { ...drafts, [boardId]: { ...EMPTY_DRAFT } }
}
