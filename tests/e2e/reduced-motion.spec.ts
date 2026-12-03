import { expect, test, type Locator, type Page } from '@playwright/test'

async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let presses = 0; presses < 12; presses += 1) {
    await page.keyboard.press('Tab')
    if (await target.evaluate((element) => element === document.activeElement)) {
      return
    }
  }
  await expect(target).toBeFocused()
}

async function expectFocusOutline(target: Locator): Promise<void> {
  const outline = await target.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      width: Number.parseFloat(style.outlineWidth),
      style: style.outlineStyle,
    }
  })
  expect(outline.style).not.toBe('none')
  expect(outline.width).toBeGreaterThan(0)
}

test('reduced motion disables animations, transitions, and scanline drift', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.locator('.composer-submit')).toBeVisible()

  const styles = await page.evaluate(() => {
    const scanlines = document.querySelector('.scanlines')
    const submit = document.querySelector('.composer-submit')
    if (scanlines === null || submit === null) {
      throw new Error('expected shell elements are missing')
    }
    const scanlineStyle = getComputedStyle(scanlines)
    const submitStyle = getComputedStyle(submit)
    return {
      animationName: scanlineStyle.animationName,
      animationDuration: scanlineStyle.animationDuration,
      transitionProperty: submitStyle.transitionProperty,
      transitionDuration: submitStyle.transitionDuration,
      scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
    }
  })

  expect(styles.animationName).toBe('none')
  expect(styles.animationDuration).toBe('0s')
  expect(styles.transitionProperty).toBe('none')
  expect(styles.transitionDuration).toBe('0s')
  expect(styles.scrollBehavior).toBe('auto')
})

test('the scanline overlay never intercepts pointer events', async ({ page }) => {
  await page.goto('/')

  await expect(page.locator('.scanlines')).toHaveCSS('pointer-events', 'none')
})

test('keyboard focus rings the board button, title input, and submit button', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.post-card').first()).toBeVisible()

  const board = page.getByRole('button', { name: 'Announcements', exact: true })
  await tabTo(page, board)
  await expectFocusOutline(board)

  const title = page.getByLabel('Title', { exact: true })
  await tabTo(page, title)
  await expectFocusOutline(title)

  const submit = page.getByRole('button', { name: 'Post to Announcements', exact: true })
  await tabTo(page, submit)
  await expectFocusOutline(submit)
})
