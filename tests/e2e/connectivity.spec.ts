import { expect, test } from '@playwright/test'

test('browser connectivity indicator', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByText('ONLINE', { exact: true })).toBeVisible()

  await context.setOffline(true)
  await expect(page.getByText('OFFLINE', { exact: true })).toBeVisible()

  const title = page.getByLabel('Title', { exact: true })
  const content = page.getByLabel('Content', { exact: true })
  const submit = page.getByRole('button', { name: 'Post to Announcements', exact: true })
  await expect(title).toBeEnabled()
  await expect(content).toBeEnabled()
  await expect(submit).toBeEnabled()

  await title.fill('Offline note')
  await content.fill('Written with the network down.')
  await submit.click()
  await expect(page.locator('.post-card').filter({ hasText: 'Offline note' })).toBeVisible()

  await context.setOffline(false)
  await expect(page.getByText('ONLINE', { exact: true })).toBeVisible()
})
