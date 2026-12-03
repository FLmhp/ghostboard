import type { ReactElement } from 'react'

import type { RepositoryError } from '../db/repositories/post-repository'

export type StatusMessageProps =
  | { variant: 'loading'; text: string }
  | { variant: 'empty'; text: string }
  | { variant: 'error'; error: RepositoryError; onRetry?: () => void }

export function StatusMessage(props: StatusMessageProps): ReactElement {
  if (props.variant === 'error') {
    return (
      <div className="status-message status-message-error">
        <p role="alert">{props.error.message}</p>
        {props.onRetry === undefined ? null : (
          <button type="button" className="retry-button" onClick={props.onRetry}>
            Retry
          </button>
        )}
      </div>
    )
  }

  return (
    <p className={`status-message status-message-${props.variant}`} data-variant={props.variant}>
      {props.text}
    </p>
  )
}
