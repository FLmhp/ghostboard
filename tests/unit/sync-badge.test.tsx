import { renderToStaticMarkup } from 'react-dom/server'

import { describe, expect, it } from 'vitest'

import { SyncBadge } from '../../src/features/sync/SyncBadge'
import type { SyncStatus } from '../../src/types/sync'
import { elementsOf, openingTag } from './helpers/markup'

const CASES: ReadonlyArray<{ status: SyncStatus; label: string }> = [
  { status: 'pending', label: 'PENDING' },
  { status: 'syncing', label: 'SYNCING' },
  { status: 'synced', label: 'SYNCED' },
  { status: 'failed', label: 'FAILED' },
]

function iconOf(html: string): string {
  const [icon] = elementsOf(html, 'svg')
  expect(icon, `expected a rendered icon in ${html}`).toBeDefined()
  return icon!
}

describe('SyncBadge', () => {
  it.each(CASES)('renders the visible $label label for $status', ({ status, label }) => {
    const html = renderToStaticMarkup(<SyncBadge status={status} />)

    expect(html).toContain(`>${label}<`)
    expect(html).toContain(`sync-badge-${status}`)
  })

  it.each(CASES)('hides the $status icon from assistive technology', ({ status }) => {
    const html = renderToStaticMarkup(<SyncBadge status={status} />)

    expect(openingTag(iconOf(html))).toContain('aria-hidden="true"')
  })

  it('uses a distinct icon for each of the four statuses', () => {
    const icons = CASES.map(({ status }) => iconOf(renderToStaticMarkup(<SyncBadge status={status} />)))

    expect(new Set(icons).size).toBe(CASES.length)
  })

  it('keeps the label as text rather than an aria-label only', () => {
    const html = renderToStaticMarkup(<SyncBadge status="failed" />)

    expect(html).toContain('FAILED')
    expect(html).not.toContain('aria-label')
  })
})
