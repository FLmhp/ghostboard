import { expect, test } from '@playwright/test'

import { queueMockDelay, queueMockFailure } from './helpers/mock-controls'

const TITLE = 'Posted while board switching'
const CONTENT = 'This draft was written on Announcements before the switch.'

test('a pending post submitted on Announcements still lands there after a detour', async ({ page }) => {
  await page.goto('/?testHooks=1')

  const announcements = page.getByRole('button', { name: 'Announcements', exact: true })
  const campus = page.getByRole('button', { name: 'Campus', exact: true })
  await expect(announcements).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('.post-card')).toHaveCount(3)

  // Bounded injected latency: the board switch happens while createPost is in flight.
  await queueMockDelay(page, 'createPost', 1500)

  const title = page.getByLabel('Title', { exact: true })
  const content = page.getByLabel('Content', { exact: true })
  await title.fill(TITLE)
  await content.fill(CONTENT)
  await page.getByRole('button', { name: 'Post to Announcements' }).click()
  await expect(page.getByRole('button', { name: 'Submitting…' })).toBeDisabled()

  await campus.click()
  await expect(campus).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('heading', { name: 'Library extends weekend hours', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: TITLE, exact: true })).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Content', { exact: true })).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Post to Campus' })).toBeEnabled()

  await announcements.click()
  await expect(announcements).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('heading', { name: TITLE, exact: true })).toHaveCount(1)
  await expect(page.locator('.post-card')).toHaveCount(4)
  await expect(page.getByRole('alert')).toHaveCount(0)
  // The successful create cleared only Announcements' draft.
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('')
})

test('a failed post on Announcements does not leak into Campus and keeps the draft', async ({ page }) => {
  await page.goto('/?testHooks=1')

  const announcements = page.getByRole('button', { name: 'Announcements', exact: true })
  const campus = page.getByRole('button', { name: 'Campus', exact: true })
  await expect(announcements).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('.post-card')).toHaveCount(3)

  await queueMockFailure(page, 'createPost', 'unavailable')

  const title = page.getByLabel('Title', { exact: true })
  const content = page.getByLabel('Content', { exact: true })
  await title.fill(TITLE)
  await content.fill(CONTENT)
  await page.getByRole('button', { name: 'Post to Announcements' }).click()

  await expect(page.getByRole('alert')).toHaveText(
    'Post was not created. Injected unavailable failure for createPost.',
  )

  await campus.click()
  await expect(campus).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('button', { name: 'Post to Campus' })).toBeEnabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Content', { exact: true })).toHaveValue('')
  await expect(page.getByRole('heading', { name: TITLE, exact: true })).toHaveCount(0)

  await announcements.click()
  await expect(announcements).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('alert')).toHaveText(
    'Post was not created. Injected unavailable failure for createPost.',
  )
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(TITLE)
  await expect(page.getByLabel('Content', { exact: true })).toHaveValue(CONTENT)
  await expect(page.locator('.post-card')).toHaveCount(3)
})
