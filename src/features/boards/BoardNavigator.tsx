import type { ReactElement } from 'react'

import { StatusMessage } from '../../components/StatusMessage'
import type { RepositoryError } from '../../db/repositories/post-repository'
import type { Board } from '../../types/board'
import type { LoadState } from './use-boards'

export interface BoardNavigatorProps {
  boards: Board[]
  activeBoardId: string | null
  loadState: LoadState
  error?: RepositoryError
  onSelectBoard: (boardId: string) => void
  onRetry: () => void
}

export function BoardNavigator({
  boards,
  activeBoardId,
  loadState,
  error,
  onSelectBoard,
  onRetry,
}: BoardNavigatorProps): ReactElement {
  if (loadState === 'loading') {
    return <StatusMessage variant="loading" text="Loading boards…" />
  }

  if (loadState === 'error') {
    return (
      <StatusMessage
        variant="error"
        error={error ?? { kind: 'unavailable', message: 'The boards could not be loaded.' }}
        onRetry={onRetry}
      />
    )
  }

  return (
    <ul className="board-list">
      {boards.map((board) => {
        const isActive = board.id === activeBoardId
        return (
          <li key={board.id}>
            <button
              type="button"
              className={`board-button${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'true' : undefined}
              onClick={() => onSelectBoard(board.id)}
            >
              {isActive ? (
                <span className="board-marker" aria-hidden="true">
                  ▸
                </span>
              ) : null}
              <span className="board-name">{board.name}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
