import { renderToStaticMarkup } from 'react-dom/server'

import { describe, expect, it } from 'vitest'

import { StatusBar } from '../../src/features/sync/StatusBar'
import { attributeValue, elementsOf, openingTagsOf } from './helpers/markup'

function renderStatusBar(connectivity: 'online' | 'offline'): string {
  return renderToStaticMarkup(
    <StatusBar connectivity={connectivity} storage="memory" syncEnabled={false} />,
  )
}

function statusItemContaining(html: string, text: string): string {
  const item = elementsOf(html, 'p').find((element) => element.includes(`>${text}<`))
  expect(item, `expected a status item containing ${text} in ${html}`).toBeDefined()
  return item!
}

/**
 * Icon tags (svg itself or a wrapping element) that are both marked with the
 * status-icon class and hidden from assistive technology.
 */
function hiddenIconTags(element: string): string[] {
  return [...openingTagsOf(element, 'svg'), ...openingTagsOf(element, 'span')].filter(
    (tag) => tag.includes('status-icon') && tag.includes('aria-hidden="true"'),
  )
}

describe('StatusBar', () => {
  it.each(['online', 'offline'] as const)(
    'describes the browser network state when %s',
    (connectivity) => {
      const html = renderStatusBar(connectivity)

      expect(html).toContain(connectivity === 'online' ? 'ONLINE' : 'OFFLINE')
      expect(html).toContain(
        connectivity === 'online' ? 'browser network is up' : 'browser network is down',
      )
      expect(html).not.toContain(connectivity === 'online' ? 'OFFLINE' : 'ONLINE<')
    },
  )

  it.each(['online', 'offline'] as const)(
    'gives the %s state an aria-hidden icon',
    (connectivity) => {
      const html = renderStatusBar(connectivity)
      const item = statusItemContaining(html, connectivity === 'online' ? 'ONLINE' : 'OFFLINE')

      expect(item).toContain('<svg')
      expect(hiddenIconTags(item)).toHaveLength(1)
    },
  )

  it('renders as a footer landmark with LOCAL DEMO MODE', () => {
    const html = renderStatusBar('online')

    expect(html).toContain('<footer')
    expect(html).toContain('LOCAL DEMO MODE')
  })

  it('states that posts live in memory on this device and are lost on reload', () => {
    const html = renderStatusBar('online')

    expect(html).toMatch(/stored in memory on this device/i)
    expect(html).toMatch(/lost on reload/i)
  })

  it('has no buttons or disabled placeholder controls', () => {
    const html = renderStatusBar('online')

    expect(html).not.toContain('<button')
    expect(html).not.toMatch(/\bdisabled\b/i)
  })

  it('names no future feature, sync result, pending count, or last-sync time', () => {
    const html = renderStatusBar('online')

    expect(html).not.toMatch(/AI Digest/i)
    expect(html).not.toMatch(/Ghost Mode/i)
    expect(html).not.toMatch(/retry sync/i)
    expect(html).not.toMatch(/last[-\s]?sync/i)
    expect(html).not.toMatch(/pending/i)
    expect(html).not.toMatch(/\d{1,2}:\d{2}/)
    expect(html).not.toMatch(/synced|syncing|success/i)
  })

  it('never claims server reachability or synchronization', () => {
    const html = renderStatusBar('online')

    expect(html).not.toMatch(/server/i)
    expect(html).not.toMatch(/reachable|connected/i)
    expect(html).not.toMatch(/sync/i)
  })

  it('describes on-device storage and counts without implying a server connection', () => {
    const html = renderToStaticMarkup(
      <StatusBar connectivity="online" storage="device" syncEnabled={false}
        pendingCount={2} failedCount={1} lastSyncedAt="2026-12-04T09:00:00.000Z" />,
    )

    expect(html).toContain('Posts are stored on this device and not sent to a server.')
    expect(html).toContain('Pending: 2 · Failed: 1')
    expect(html).not.toContain('Last synced:')
    expect(html).not.toContain('SYNC ENABLED')
  })

  it('reports the last successful sync separately from browser connectivity', () => {
    const html = renderToStaticMarkup(
      <StatusBar connectivity="offline" storage="device" syncEnabled
        pendingCount={0} failedCount={0} lastSyncedAt="2026-12-04T09:00:00.000Z" />,
    )

    expect(html).toContain('OFFLINE')
    expect(html).toContain('SYNC ENABLED')
    const [time] = elementsOf(html, 'time')
    expect(html).toContain('Last synced:')
    expect(attributeValue(time!, 'datetime')).toBe('2026-12-04T09:00:00.000Z')
    expect(time).toContain('2026-12-04 09:00:00 UTC')
    expect(html).not.toContain('LOCAL DEMO MODE')
  })

  it('pairs a backend error with an explicit retry without claiming a successful sync', () => {
    const html = renderToStaticMarkup(
      <StatusBar connectivity="online" storage="device" syncEnabled
        pendingCount={1} failedCount={0} syncError="Guest sign-in failed. Try again."
        onRetry={() => {}} />,
    )

    expect(html).toContain('role="alert">Guest sign-in failed. Try again.')
    expect(html).toContain('>Retry sync</button>')
    expect(html).not.toContain('Last synced:')
  })
})
