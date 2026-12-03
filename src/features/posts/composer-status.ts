import type { FieldErrors } from '../../lib/post-validator'
import type { Post } from '../../types/post'
import type { RepositoryResult } from '../../db/repositories/post-repository'

export interface ComposerStatus {
  submitting: boolean
  fieldErrors: FieldErrors
  submitError?: string
}

export type ComposerStatusMap = Readonly<Record<string, ComposerStatus>>

export const IDLE_COMPOSER_STATUS: ComposerStatus = { submitting: false, fieldErrors: {} }

export function getComposerStatus(
  statuses: ComposerStatusMap,
  boardId: string,
): ComposerStatus {
  return statuses[boardId] ?? IDLE_COMPOSER_STATUS
}

export function setComposerStatus(
  statuses: ComposerStatusMap,
  boardId: string,
  status: ComposerStatus,
): ComposerStatusMap {
  return { ...statuses, [boardId]: status }
}

/**
 * Derives the next status map from a settled createPost result for boardId.
 * Only the entry for boardId changes.
 */
export function applySubmitResult(
  statuses: ComposerStatusMap,
  boardId: string,
  result: RepositoryResult<Post>,
): ComposerStatusMap {
  const previous = getComposerStatus(statuses, boardId)

  if (result.ok) {
    return setComposerStatus(statuses, boardId, { submitting: false, fieldErrors: {} })
  }

  if (result.error.kind === 'validation') {
    return setComposerStatus(statuses, boardId, {
      ...previous,
      submitting: false,
      fieldErrors: result.error.fieldErrors ?? {},
    })
  }

  return setComposerStatus(statuses, boardId, {
    ...previous,
    submitting: false,
    submitError: result.error.message,
  })
}
