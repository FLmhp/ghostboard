import { expect, test } from '@playwright/test'

test('the 375px navigator opens and closes from the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto('/')

  const toggle = page.getByRole('button', { name: 'Boards', exact: true })
  const panel = page.locator('#board-panel')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(await toggle.getAttribute('aria-controls')).toBe('board-panel')
  await expect(panel).toBeHidden()

  await page.keyboard.press('Tab')
  await expect(toggle).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(panel).toBeVisible()

  const board = panel.getByRole('button', { name: 'Announcements', exact: true })
  await expect(board).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(board).toBeFocused()
  await page.keyboard.press('Escape')

  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(panel).toBeHidden()
  await expect(toggle).toBeFocused()
})

test('the navigator is a persistent sidebar at 1280px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  await expect(page.getByRole('button', { name: 'Boards', exact: true })).toBeHidden()
  await expect(page.locator('#board-panel')).toBeVisible()
  await expect(page.locator('.board-list')).toBeVisible()
  await expect(page.locator('.site-nav')).toHaveCSS('position', 'sticky')
})
