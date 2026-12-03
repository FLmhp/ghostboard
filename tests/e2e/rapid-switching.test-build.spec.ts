import { expect, test } from '@playwright/test'

import {
  installMockControls,
  queueMockDelay,
  queueMockFailure,
} from './helpers/mock-controls'

const STALE_MS = 2000

/**
 * Task 9.8, first case: the first Announcements read is both slow and failing.
 * A → B → A supersedes it; the latest read wins and the stale failure must
 * never surface once it settles.
 */
test('the latest board read wins over a slow, failing earlier one', async ({ page }) => {
  await installMockControls(page, [
    { type: 'delay', operation: 'listPostsByBoard', ms: STALE_MS },
    { type: 'fail', operation: 'listPostsByBoard', kind: 'unavailable' },
  ])
  await page.goto('/?testHooks=1')

  const announcements = page.getByRole('button', { name: 'Announcements', exact: true })
  const campus = page.getByRole('button', { name: 'Campus', exact: true })

  // The deferred first read has started; its injected delay is in flight.
  await expect(announcements).toHaveAttribute('aria-current', 'true')
  await expect(page.getByText('Loading posts…')).toBeVisible()

  await campus.click()
  await expect(campus).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('heading', { name: 'Library extends weekend hours', exact: true })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)

  await announcements.click()
  await expect(announcements).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('heading', { name: 'GhostBoard is back online', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Library extends weekend hours', exact: true })).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)

  // Wait out the injected latency so the stale request has definitely settled.
  await page.waitForTimeout(STALE_MS + 600)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText('Loading posts…')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'GhostBoard is back online', exact: true })).toBeVisible()
  await expect(page.locator('.post-card')).toHaveCount(3)
})

/**
 * Task 9.8, second case: Retry stays reachable while a retry is loading, so a
 * second press supersedes the slower, failing first retry.
 */
test('pressing Retry twice applies only the latest response', async ({ page }) => {
  await installMockControls(page, [
    { type: 'fail', operation: 'listPostsByBoard', kind: 'unavailable' },
  ])
  await page.goto('/?testHooks=1')

  const announcements = page.getByRole('button', { name: 'Announcements', exact: true })
  const feed = page.locator('.board-feed')
  await expect(announcements).toHaveAttribute('aria-current', 'true')
  await expect(feed.getByRole('alert')).toHaveText(
    'Injected unavailable failure for listPostsByBoard.',
  )

  const retry = feed.getByRole('button', { name: 'Retry' })
  await expect(retry).toHaveCount(1)

  // The first retry is slow and fails; the second is immediate and succeeds.
  await queueMockDelay(page, 'listPostsByBoard', STALE_MS)
  await queueMockFailure(page, 'listPostsByBoard', 'unavailable')

  await retry.click()
  await expect(page.getByText('Loading posts…')).toBeVisible()
  await expect(retry).toHaveCount(1)

  await retry.click()
  await expect(page.getByRole('heading', { name: 'GhostBoard is back online', exact: true })).toBeVisible()
  await expect(page.locator('.post-card')).toHaveCount(3)
  await expect(feed.getByRole('alert')).toHaveCount(0)

  // The superseded retry settles late with its injected failure; it must be dropped.
  await page.waitForTimeout(STALE_MS + 600)
  await expect(feed.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText('Loading posts…')).toHaveCount(0)
  await expect(page.locator('.post-card')).toHaveCount(3)
})
