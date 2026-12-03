import { renderToStaticMarkup } from 'react-dom/server'

import { describe, expect, it, vi } from 'vitest'

import { BoardNavigator } from '../../src/features/boards/BoardNavigator'
import { seedBoards } from '../../src/db/repositories/seed-data'
import { elementsOf, openingTag } from './helpers/markup'

const ANNOUNCEMENTS_ID = '00000000-0000-4000-8000-000000000001'
const BOARD_NAMES = ['Announcements', 'Campus', 'Events', 'General', 'Help'] as const

function buttonNamed(html: string, name: string): string {
  const button = elementsOf(html, 'button').find((element) => element.includes(`>${name}<`))
  expect(button, `expected a board button named ${name} in ${html}`).toBeDefined()
  return button!
}

describe('BoardNavigator', () => {
  it('shows loading text while boards load', () => {
    const html = renderToStaticMarkup(
      <BoardNavigator
        boards={[]}
        activeBoardId={null}
        loadState="loading"
        onSelectBoard={vi.fn()}
        onRetry={vi.fn()}
      />,
    )

    expect(html).toContain('Loading boards…')
    expect(html).not.toContain('role="alert"')
    expect(html).not.toContain('<button')
  })

  it('shows the error with role="alert" and a Retry button', () => {
    const html = renderToStaticMarkup(
      <BoardNavigator
        boards={[]}
        activeBoardId={null}
        loadState="error"
        error={{ kind: 'unavailable', message: 'The boards could not be loaded.' }}
        onSelectBoard={vi.fn()}
        onRetry={vi.fn()}
      />,
    )

    expect(html).toContain('role="alert"')
    expect(html).toContain('The boards could not be loaded.')
    expect(html).toContain('>Retry<')
  })

  it('lists the five boards in repository order', () => {
    expect(seedBoards.map((board) => board.name)).toEqual([...BOARD_NAMES])

    const html = renderToStaticMarkup(
      <BoardNavigator
        boards={seedBoards}
        activeBoardId={ANNOUNCEMENTS_ID}
        loadState="ready"
        onSelectBoard={vi.fn()}
        onRetry={vi.fn()}
      />,
    )

    expect(elementsOf(html, 'button')).toHaveLength(BOARD_NAMES.length)

    const positions = BOARD_NAMES.map((name) => html.indexOf(`>${name}<`))
    for (const position of positions) {
      expect(position).toBeGreaterThan(-1)
    }
    expect(positions).toEqual([...positions].sort((left, right) => left - right))
  })

  it('marks only the active board with aria-current and a visible marker', () => {
    const html = renderToStaticMarkup(
      <BoardNavigator
        boards={seedBoards}
        activeBoardId={ANNOUNCEMENTS_ID}
        loadState="ready"
        onSelectBoard={vi.fn()}
        onRetry={vi.fn()}
      />,
    )

    const active = buttonNamed(html, 'Announcements')
    expect(openingTag(active)).toContain('aria-current="true"')
    expect(active).toContain('▸')

    for (const name of ['Campus', 'Events', 'General', 'Help']) {
      const button = buttonNamed(html, name)
      expect(openingTag(button)).not.toContain('aria-current')
      expect(button).not.toContain('▸')
    }
  })

  it('renders every board as a keyboard-operable button', () => {
    const html = renderToStaticMarkup(
      <BoardNavigator
        boards={seedBoards}
        activeBoardId={ANNOUNCEMENTS_ID}
        loadState="ready"
        onSelectBoard={vi.fn()}
        onRetry={vi.fn()}
      />,
    )

    for (const button of elementsOf(html, 'button')) {
      expect(openingTag(button)).toContain('type="button"')
    }
  })
})
