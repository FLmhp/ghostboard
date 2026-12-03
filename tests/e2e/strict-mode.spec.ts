import { expect, test } from '@playwright/test'

import { waitForMockHooks } from './helpers/mock-controls'

const CREATED_TITLE = 'StrictMode single render probe'

/**
 * Task 9.12 runs on the Test_Build dev server (port 5173), where React
 * StrictMode double-invokes mount effects. The repository is created once per
 * page lifetime; loading must not be stuck and posts must render exactly once.
 */
test('StrictMode double effects load and render each post exactly once', async ({ page }) => {
  const duplicateKeyWarnings: string[] = []
  page.on('console', (message) => {
    if (/same key/i.test(message.text())) {
      duplicateKeyWarnings.push(message.text())
    }
  })

  await page.goto('/?testHooks=1')

  const announcements = page.getByRole('button', { name: 'Announcements', exact: true })
  const campus = page.getByRole('button', { name: 'Campus', exact: true })

  await expect(announcements).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('.post-card')).toHaveCount(3)
  await expect(page.getByText('Loading boards…')).toHaveCount(0)
  await expect(page.getByText('Loading posts…')).toHaveCount(0)

  const seedTitles = await page.locator('.post-title').allTextContents()
  expect(seedTitles).toHaveLength(3)
  expect(new Set(seedTitles).size).toBe(3)

  // The surviving interface exists after the mount/cleanup/remount cycle.
  await waitForMockHooks(page)

  const title = page.getByLabel('Title', { exact: true })
  const content = page.getByLabel('Content', { exact: true })
  await title.fill(CREATED_TITLE)
  await content.fill('Created once even though dev effects run twice.')
  await page.getByRole('button', { name: 'Post to Announcements' }).click()

  await expect(page.getByRole('heading', { name: CREATED_TITLE, exact: true })).toHaveCount(1)
  await expect(page.locator('.post-card')).toHaveCount(4)

  await campus.click()
  await expect(campus).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('heading', { name: CREATED_TITLE, exact: true })).toHaveCount(0)

  await announcements.click()
  await expect(announcements).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('heading', { name: CREATED_TITLE, exact: true })).toHaveCount(1)
  await expect(page.locator('.post-card')).toHaveCount(4)

  // The installed hooks must drive the surviving repository: one injected
  // failure for one board read appears exactly once.
  await page.evaluate(() => {
    const hooks = window.__ghostboardTestHooks
    if (hooks === undefined) {
      throw new Error('GhostBoard test hooks are not installed')
    }
    hooks.failNextCall('listPostsByBoard', 'unavailable')
  })

  await campus.click()
  await expect(campus).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('alert')).toHaveCount(1)
  await expect(page.getByRole('alert')).toHaveText(
    'Injected unavailable failure for listPostsByBoard.',
  )
  await expect(page.locator('.board-feed').getByRole('button', { name: 'Retry' })).toHaveCount(1)

  expect(duplicateKeyWarnings).toEqual([])
})
