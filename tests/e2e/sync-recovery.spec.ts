import { expect, test, type Page } from '@playwright/test'

/**
 * This spec talks to a real hosted project. It is opt-in so the regular local
 * suite never touches a remote database. The parent run supplies both the
 * worker build environment and these test-runner variables.
 */
const LIVE_SYNC = process.env.GHOSTBOARD_E2E_LIVE_SYNC === '1'
const SUPABASE_URL = process.env.VITE_SUPABASE_URL?.trim() ?? ''
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY?.trim() ?? ''

async function waitForServiceWorkerControl(page: Page): Promise<void> {
  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.ready
    return registration.active?.state === 'activated'
  })

  if (!(await page.evaluate(() => navigator.serviceWorker.controller !== null))) {
    await page.reload()
  }

  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
}

async function countHostedPosts(title: string): Promise<number> {
  const base = SUPABASE_URL.replace(/\/+$/, '')
  const url = `${base}/rest/v1/posts?select=mutation_id&title=eq.${encodeURIComponent(title)}`

  const response = await fetch(url, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      Prefer: 'count=exact',
    },
  })
  if (!response.ok) {
    throw new Error(`Hosted post count failed with HTTP ${response.status}.`)
  }

  const rows: unknown = await response.json()
  if (!Array.isArray(rows)) {
    throw new Error('Hosted post count returned a non-array response.')
  }

  const range = /^[^/]+\/(\d+)$/.exec(response.headers.get('content-range') ?? '')
  return range === null ? rows.length : Number(range[1])
}

test.describe('hosted sync recovery', () => {
  test.skip(
    !LIVE_SYNC,
    'Set GHOSTBOARD_E2E_LIVE_SYNC=1 with a hosted Supabase project to run this spec.',
  )

  test('an offline post stays PENDING across reload, then SYNCs to exactly one server row', async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000)

    if (SUPABASE_URL === '' || SUPABASE_ANON_KEY === '') {
      throw new Error(
        'GHOSTBOARD_E2E_LIVE_SYNC=1 requires VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY '
        + 'in the Playwright process environment.',
      )
    }

    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const title = `Sync recovery ${suffix}`
    const content = 'Composed offline, then acknowledged by the hosted sync RPC.'

    await page.goto('/')
    await expect(page.locator('.post-card').first()).toBeVisible()
    // Proves the preview worker was built with the live public client.
    await expect(page.getByRole('contentinfo')).toContainText('SYNC ENABLED')
    await waitForServiceWorkerControl(page)

    await context.setOffline(true)
    expect(await page.evaluate(() => navigator.onLine)).toBe(false)

    await page.reload()
    await expect(page.getByRole('main')).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Boards' })).toBeVisible()

    await page.getByLabel('Title', { exact: true }).fill(title)
    await page.getByLabel('Content', { exact: true }).fill(content)
    await page.getByRole('button', { name: 'Post to Announcements', exact: true }).click()

    const card = page.locator('.post-card').filter({ hasText: title })
    await expect(card).toHaveCount(1)
    await expect(card.getByText('PENDING', { exact: true })).toBeVisible()
    await expect(card.getByText('SYNCED', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('contentinfo')).toContainText('Pending: 1 · Failed: 0')

    // The durable copy, not an in-memory echo, must survive the reload.
    await page.reload()
    await expect(page.getByRole('main')).toBeVisible()

    const restored = page.locator('.post-card').filter({ hasText: title })
    await expect(restored).toHaveCount(1)
    await expect(restored.getByText('PENDING', { exact: true })).toBeVisible()
    await expect(restored.getByText('SYNCED', { exact: true })).toHaveCount(0)

    await context.setOffline(false)
    await page.waitForFunction(() => navigator.onLine)

    await expect(restored.getByText('SYNCED', { exact: true })).toBeVisible({ timeout: 60_000 })
    await expect(restored.getByText('PENDING', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('contentinfo')).toContainText('Pending: 0 · Failed: 0', {
      timeout: 60_000,
    })

    await expect
      .poll(() => countHostedPosts(title), {
        message: 'the hosted posts table should hold exactly one row for this title',
        timeout: 30_000,
        intervals: [500, 1_000, 2_000],
      })
      .toBe(1)
  })
})
