import { expect, test } from '@playwright/test'

test('selecting a board updates the feed and aria-current', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.post-card').first()).toBeVisible()

  await page.getByRole('button', { name: 'Campus', exact: true }).click()

  await expect(page.locator('#board-heading')).toHaveText('Campus')
  await expect(
    page.getByRole('button', { name: 'Campus', exact: true }),
  ).toHaveAttribute('aria-current', 'true')
  await expect(
    page.getByRole('button', { name: 'Announcements', exact: true }),
  ).not.toHaveAttribute('aria-current')
  await expect(page.getByText('Library extends weekend hours', { exact: true })).toBeVisible()
  await expect(page.getByText('GhostBoard is back online', { exact: true })).toHaveCount(0)
})

test('the Help board shows its empty state', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.post-card').first()).toBeVisible()

  await page.getByRole('button', { name: 'Help', exact: true }).click()

  await expect(page.locator('#board-heading')).toHaveText('Help')
  await expect(
    page.getByText('No posts yet on Help. Write the first one.', { exact: true }),
  ).toBeVisible()
})

test('a board can be activated from the keyboard', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.post-card').first()).toBeVisible()

  // At the default 1280px viewport the toggle is hidden, so board buttons come first.
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  const campus = page.getByRole('button', { name: 'Campus', exact: true })
  await expect(campus).toBeFocused()

  await page.keyboard.press('Enter')
  await expect(page.locator('#board-heading')).toHaveText('Campus')
  await expect(campus).toHaveAttribute('aria-current', 'true')
})

test('selecting a board at 375px closes the navigator and restores toggle focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto('/')

  const toggle = page.getByRole('button', { name: 'Boards', exact: true })
  await expect(toggle).toBeVisible()
  await toggle.click()
  await expect(page.locator('#board-panel')).toBeVisible()

  await page.getByRole('button', { name: 'Help', exact: true }).click()

  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('#board-panel')).toBeHidden()
  await expect(toggle).toBeFocused()
  await expect(
    page.getByText('No posts yet on Help. Write the first one.', { exact: true }),
  ).toBeVisible()
})
