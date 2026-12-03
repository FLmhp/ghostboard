import { expect, test } from '@playwright/test'

import { queueMockDelay } from './helpers/mock-controls'

const TITLE = 'Double submit probe'
const CONTENT = 'One submit only, even when the button is pressed again.'

/**
 * Task 9.6: the DOM is the oracle because the Test_Build repository exposes no
 * read access from the page. The first createPost is held for a bounded,
 * injected latency so the second submit attempt happens while it is pending.
 */
test('submitting twice while the first create is pending adds one post', async ({ page }) => {
  await page.goto('/?testHooks=1')

  const announcements = page.getByRole('button', { name: 'Announcements', exact: true })
  await expect(announcements).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('.post-card')).toHaveCount(3)

  await queueMockDelay(page, 'createPost', 1200)

  const title = page.getByLabel('Title', { exact: true })
  const content = page.getByLabel('Content', { exact: true })
  await title.fill(TITLE)
  await content.fill(CONTENT)

  // Class-based because the accessible name changes while submitting.
  const submit = page.locator('.post-composer .composer-submit')
  await submit.click()

  // Pending controls: submit disabled, inputs readOnly, label reflects work.
  await expect(submit).toBeDisabled()
  await expect(submit).toHaveText('Submitting…')
  await expect(title).toHaveJSProperty('readOnly', true)
  await expect(content).toHaveJSProperty('readOnly', true)

  // Second attempts before the first create resolves: one button click, one Enter.
  await submit.click({ force: true })
  await title.press('Enter')

  await expect(page.getByRole('heading', { name: TITLE, exact: true })).toHaveCount(1)
  await expect(page.locator('.post-card')).toHaveCount(4)

  await expect(submit).toHaveText('Post to Announcements')
  await expect(submit).toBeEnabled()
  await expect(title).toHaveValue('')
  await expect(content).toHaveValue('')
})
