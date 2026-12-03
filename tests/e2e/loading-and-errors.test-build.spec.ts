import { expect, test } from '@playwright/test'

import { installMockControls } from './helpers/mock-controls'

/**
 * Task 9.9. Req 7.7 draft retention for a Board-list failure is NOT VERIFIED
 * here by design: with no Active_Board there is no Post_Composer and therefore
 * no draft to retain (Req 7.9).
 */
test('loading text appears in the navigator and the feed while both reads are pending', async ({ page }) => {
  await installMockControls(page, [
    { type: 'delay', operation: 'listBoards', ms: 1500 },
    { type: 'delay', operation: 'listPostsByBoard', ms: 1500 },
  ])
  await page.goto('/?testHooks=1')

  // The header also says "Loading boards…", so scope this to the navigator.
  const nav = page.getByRole('navigation', { name: 'Boards' })
  await expect(nav.getByText('Loading boards…')).toBeVisible()

  const announcements = page.getByRole('button', { name: 'Announcements', exact: true })
  await expect(announcements).toHaveAttribute('aria-current', 'true')
  await expect(page.getByText('Loading posts…')).toBeVisible()

  await expect(page.getByRole('heading', { name: 'GhostBoard is back online', exact: true })).toBeVisible()
  await expect(nav.getByText('Loading boards…')).toHaveCount(0)
  await expect(page.getByText('Loading posts…')).toHaveCount(0)
  await expect(page.locator('.post-card')).toHaveCount(3)
})

test('a board-list failure shows Retry, hides the composer, and recovers to Announcements', async ({ page }) => {
  await installMockControls(page, [
    { type: 'fail', operation: 'listBoards', kind: 'unavailable' },
  ])
  await page.goto('/?testHooks=1')

  const nav = page.getByRole('navigation', { name: 'Boards' })
  const navRetry = nav.getByRole('button', { name: 'Retry' })

  await expect(nav.getByRole('alert')).toHaveText('Injected unavailable failure for listBoards.')
  await expect(page.getByRole('banner')).toContainText('Boards unavailable')
  await expect(navRetry).toHaveCount(1)
  await expect(page.getByLabel('Title', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Content', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Post to / })).toHaveCount(0)

  await navRetry.click()

  await expect(page.getByRole('button', { name: 'Announcements', exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  )
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Content', { exact: true })).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Post to Announcements' })).toBeEnabled()
  await expect(nav.getByRole('button', { name: 'Retry' })).toHaveCount(0)
})

test('a post-list failure keeps the composer and draft, and Retry recovers without losing it', async ({ page }) => {
  const title = 'Draft survives the failure'
  const content = 'Typed before the injected post-list failure arrived.'

  // The first read is slow, then fails. Both the delay and the failure are
  // reserved when the call starts, so typing happens while it is still pending.
  await installMockControls(page, [
    { type: 'delay', operation: 'listPostsByBoard', ms: 2000 },
    { type: 'fail', operation: 'listPostsByBoard', kind: 'unavailable' },
  ])
  await page.goto('/?testHooks=1')

  const announcements = page.getByRole('button', { name: 'Announcements', exact: true })
  const feed = page.locator('.board-feed')
  await expect(announcements).toHaveAttribute('aria-current', 'true')
  await expect(page.getByText('Loading posts…')).toBeVisible()

  const titleInput = page.getByLabel('Title', { exact: true })
  const contentInput = page.getByLabel('Content', { exact: true })
  await titleInput.fill(title)
  await contentInput.fill(content)

  await expect(feed.getByRole('alert')).toHaveText(
    'Injected unavailable failure for listPostsByBoard.',
  )
  await expect(feed.getByRole('button', { name: 'Retry' })).toHaveCount(1)
  await expect(titleInput).toHaveValue(title)
  await expect(contentInput).toHaveValue(content)

  await feed.getByRole('button', { name: 'Retry' }).click()

  await expect(page.getByRole('heading', { name: 'GhostBoard is back online', exact: true })).toBeVisible()
  await expect(feed.getByRole('alert')).toHaveCount(0)
  await expect(titleInput).toHaveValue(title)
  await expect(contentInput).toHaveValue(content)
})
