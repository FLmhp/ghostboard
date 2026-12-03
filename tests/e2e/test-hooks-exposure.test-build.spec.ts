import { expect, test } from '@playwright/test'

import { waitForMockHooks } from './helpers/mock-controls'

test('the Test_Build exposes no hooks without the explicit query flag', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('button', { name: 'Announcements', exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  )
  await expect(page.locator('.post-card')).toHaveCount(3)

  expect(await page.evaluate(() => typeof window.__ghostboardTestHooks)).toBe('undefined')
  expect(await page.evaluate(() => window.__ghostboardTestHooks === undefined)).toBe(true)
})

test('the Test_Build with ?testHooks=1 exposes callable failNextCall and delayNextCall', async ({ page }) => {
  await page.goto('/?testHooks=1')

  await expect(page.getByRole('button', { name: 'Announcements', exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  )
  await waitForMockHooks(page)

  const shape = await page.evaluate(() => ({
    failNextCall: typeof window.__ghostboardTestHooks?.failNextCall,
    delayNextCall: typeof window.__ghostboardTestHooks?.delayNextCall,
  }))

  expect(shape).toEqual({ failNextCall: 'function', delayNextCall: 'function' })
})
