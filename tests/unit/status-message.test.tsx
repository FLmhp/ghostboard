import { renderToStaticMarkup } from 'react-dom/server'

import { describe, expect, it, vi } from 'vitest'

import { LiveRegion } from '../../src/components/LiveRegion'
import { StatusMessage } from '../../src/components/StatusMessage'
import { elementsOf, openingTag } from './helpers/markup'

const LOADING_TEXT = 'Loading boards…'
const EMPTY_TEXT = 'No posts yet on Campus.'

describe('StatusMessage', () => {
  it('renders the loading text without a live role', () => {
    const html = renderToStaticMarkup(<StatusMessage variant="loading" text={LOADING_TEXT} />)

    expect(html).toContain(LOADING_TEXT)
    expect(html).not.toContain('role=')
    expect(html).not.toContain('aria-live')
    expect(html).not.toContain('<button')
  })

  it('renders the empty text without a live role', () => {
    const html = renderToStaticMarkup(<StatusMessage variant="empty" text={EMPTY_TEXT} />)

    expect(html).toContain(EMPTY_TEXT)
    expect(html).not.toContain('role=')
    expect(html).not.toContain('aria-live')
    expect(html).not.toContain('<button')
  })

  it('renders an error with role="alert" and a Retry button with an accessible name', () => {
    const onRetry = vi.fn()
    const html = renderToStaticMarkup(
      <StatusMessage
        variant="error"
        error={{ kind: 'unavailable', message: 'The boards could not be loaded.' }}
        onRetry={onRetry}
      />,
    )

    expect(html).toContain('role="alert"')
    expect(html).toContain('The boards could not be loaded.')

    const [button] = elementsOf(html, 'button')
    expect(button, 'expected a Retry button').toBeDefined()
    expect(button).toContain('>Retry<')
    expect(openingTag(button!)).toContain('type="button"')
  })

  it('does not render a Retry button when no retry handler is supplied', () => {
    const html = renderToStaticMarkup(
      <StatusMessage
        variant="error"
        error={{ kind: 'unavailable', message: 'The boards could not be loaded.' }}
      />,
    )

    expect(html).toContain('role="alert"')
    expect(html).not.toContain('<button')
  })
})

describe('LiveRegion', () => {
  it('is a polite, atomic live region carrying the message', () => {
    const html = renderToStaticMarkup(<LiveRegion message="Loaded 5 boards." />)

    expect(html).toContain('aria-live="polite"')
    expect(html).toContain('aria-atomic="true"')
    expect(html).toContain('Loaded 5 boards.')
    expect(html).not.toContain('role="alert"')
  })
})
