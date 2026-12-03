import { useRef, type FormEvent, type ReactElement } from 'react'

import {
  countCharacters,
  validatePostInput,
  type FieldErrors,
  type ValidPostInput,
} from '../../lib/post-validator'
import type { Board } from '../../types/board'
import type { ComposerStatus } from './composer-status'

export interface PostComposerProps {
  activeBoard: Board
  draft: { title: string; content: string }
  onDraftChange: (draft: { title: string; content: string }) => void
  onInvalid: (errors: FieldErrors) => void
  onSubmit: (input: ValidPostInput) => Promise<void>
  status: ComposerStatus
}

export function PostComposer({
  activeBoard,
  draft,
  onDraftChange,
  onInvalid,
  onSubmit,
  status,
}: PostComposerProps): ReactElement {
  const titleRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLTextAreaElement>(null)

  const titleId = `composer-title-${activeBoard.id}`
  const contentId = `composer-content-${activeBoard.id}`
  const titleErrorId = `${titleId}-error`
  const contentErrorId = `${contentId}-error`
  const titleCounterId = `${titleId}-counter`
  const contentCounterId = `${contentId}-counter`

  const titleError = status.fieldErrors.title
  const contentError = status.fieldErrors.content

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (status.submitting) {
      return
    }
    const result = validatePostInput(draft)
    if (!result.valid) {
      onInvalid(result.errors)
      if (result.errors.title !== undefined) {
        titleRef.current?.focus()
      } else {
        contentRef.current?.focus()
      }
      return
    }
    void onSubmit(result.value)
  }

  return (
    <section className="post-composer" aria-labelledby="composer-heading">
      <h2 id="composer-heading" className="composer-heading">
        New post on {activeBoard.name}
      </h2>
      <form onSubmit={handleSubmit} noValidate>
        <div className="composer-field">
          <label htmlFor={titleId}>Title</label>
          <input
            ref={titleRef}
            id={titleId}
            name="title"
            type="text"
            readOnly={status.submitting}
            value={draft.title}
            onChange={(event) => onDraftChange({ title: event.target.value, content: draft.content })}
            aria-describedby={`${titleCounterId}${titleError === undefined ? '' : ` ${titleErrorId}`}`}
            aria-invalid={titleError === undefined ? undefined : true}
          />
          <div className="composer-field-meta">
            <span id={titleCounterId} className="composer-counter">
              {countCharacters(draft.title)} / 100
            </span>
            {titleError === undefined ? null : (
              <span id={titleErrorId} className="field-error">
                {titleError}
              </span>
            )}
          </div>
        </div>

        <div className="composer-field">
          <label htmlFor={contentId}>Content</label>
          <textarea
            ref={contentRef}
            id={contentId}
            name="content"
            rows={6}
            readOnly={status.submitting}
            value={draft.content}
            onChange={(event) => onDraftChange({ title: draft.title, content: event.target.value })}
            aria-describedby={`${contentCounterId}${contentError === undefined ? '' : ` ${contentErrorId}`}`}
            aria-invalid={contentError === undefined ? undefined : true}
          />
          <div className="composer-field-meta">
            <span id={contentCounterId} className="composer-counter">
              {countCharacters(draft.content)} / 2000
            </span>
            {contentError === undefined ? null : (
              <span id={contentErrorId} className="field-error">
                {contentError}
              </span>
            )}
          </div>
        </div>

        {status.submitError === undefined ? null : (
          <p className="composer-error" role="alert">
            Post was not created. {status.submitError}
          </p>
        )}

        <button type="submit" className="composer-submit" disabled={status.submitting}>
          {status.submitting ? 'Submitting…' : `Post to ${activeBoard.name}`}
        </button>
      </form>
    </section>
  )
}
