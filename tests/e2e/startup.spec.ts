import { expect, test } from '@playwright/test'

test('startup renders the shell, default board, and empty Help board', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('banner')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Boards' })).toBeVisible()
  await expect(page.getByRole('main')).toBeVisible()
  await expect(page.getByRole('contentinfo')).toBeVisible()

  await expect(page.locator('.board-list .board-name')).toHaveText([
    'Announcements',
    'Campus',
    'Events',
    'General',
    'Help',
  ])

  const announcements = page.getByRole('button', { name: 'Announcements', exact: true })
  await expect(announcements).toHaveAttribute('aria-current', 'true')

  await expect(page.getByText('ONLINE', { exact: true })).toBeVisible()
  await expect(page.getByText('LOCAL DEMO MODE', { exact: true })).toBeVisible()
  await expect(
    page.getByText('Posts are stored on this device and not sent to a server.'),
  ).toBeVisible()

  await expect(page.locator('.post-card').first()).toBeVisible()
  await expect(page.getByText(/No posts yet on Announcements\./)).toHaveCount(0)

  await expect(page.getByRole('button', { name: /^generate digest$/i })).toBeEnabled()
  for (const name of [/ghost mode/i, /retry sync/i]) {
    await expect(page.getByRole('button', { name })).toHaveCount(0)
    await expect(page.getByRole('link', { name })).toHaveCount(0)
  }

  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await expect(
    page.getByText('No posts yet on Help. Write the first one.', { exact: true }),
  ).toBeVisible()
})
