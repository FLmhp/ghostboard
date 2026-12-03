import { expect, test } from '@playwright/test'

test('a Normal_Build never exposes test hooks', async ({ page }) => {
  await page.goto('/?testHooks=1')
  await expect(page.locator('.post-card').first()).toBeVisible()
  expect(
    await page.evaluate(() => window.__ghostboardTestHooks),
  ).toBeUndefined()

  await page.getByRole('button', { name: 'Campus', exact: true }).click()
  await expect(page.locator('#board-heading')).toHaveText('Campus')
  await expect(page.locator('.post-card').first()).toBeVisible()
  expect(
    await page.evaluate(() => window.__ghostboardTestHooks),
  ).toBeUndefined()

  await page.getByLabel('Title', { exact: true }).fill('Normal build note')
  await page.getByLabel('Content', { exact: true }).fill('No hooks here.')
  await page.getByRole('button', { name: 'Post to Campus', exact: true }).click()
  await expect(page.locator('.post-card').filter({ hasText: 'Normal build note' })).toBeVisible()
  expect(
    await page.evaluate(() => window.__ghostboardTestHooks),
  ).toBeUndefined()

  await page.goto('/')
  await expect(page.locator('.post-card').first()).toBeVisible()
  expect(
    await page.evaluate(() => window.__ghostboardTestHooks),
  ).toBeUndefined()
})
