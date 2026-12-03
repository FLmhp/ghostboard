import { expect, test, type Page } from '@playwright/test'

const OFFLINE_TITLE = 'Offline persistence probe'
const OFFLINE_CONTENT = 'Composed while the network was down.'

/**
 * Waits for an activated worker and for it to control this page. A first load
 * can finish before clientsClaim runs, so reload once online if needed.
 */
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

test('an offline reload serves the shell and a new post stays PENDING after reload', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await expect(page.locator('.post-card').first()).toBeVisible()
  await waitForServiceWorkerControl(page)

  await context.setOffline(true)
  expect(await page.evaluate(() => navigator.onLine)).toBe(false)

  // The navigation itself must come from the precache.
  await page.reload()
  await expect(page.getByRole('main')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Boards' })).toBeVisible()
  await expect(page.locator('.post-card').first()).toBeVisible()
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)

  await page.getByLabel('Title', { exact: true }).fill(OFFLINE_TITLE)
  await page.getByLabel('Content', { exact: true }).fill(OFFLINE_CONTENT)
  await page.getByRole('button', { name: 'Post to Announcements', exact: true }).click()

  const card = page.locator('.post-card').filter({ hasText: OFFLINE_TITLE })
  await expect(card).toHaveCount(1)
  await expect(card.locator('.post-title')).toHaveText(OFFLINE_TITLE)
  await expect(card.getByText('PENDING', { exact: true })).toBeVisible()

  // A second offline reload must show the same distinct post, still unsent.
  await page.reload()
  await expect(page.getByRole('main')).toBeVisible()

  const afterReload = page.locator('.post-card').filter({ hasText: OFFLINE_TITLE })
  await expect(afterReload).toHaveCount(1)
  await expect(afterReload.locator('.post-title')).toHaveText(OFFLINE_TITLE)
  await expect(afterReload.getByText('PENDING', { exact: true })).toBeVisible()
  await expect(afterReload.getByText('SYNCED', { exact: true })).toHaveCount(0)
})
