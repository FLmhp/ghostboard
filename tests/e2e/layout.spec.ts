import { expect, test, type Page } from '@playwright/test'

const VIEWPORTS = [320, 375, 1280, 1920] as const

interface Overflow {
  tag: string
  className: string
  left: number
  right: number
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const viewportWidth = page.viewportSize()?.width ?? 0
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(scrollWidth).toBeLessThanOrEqual(viewportWidth)

  const offenders = await page.evaluate((width): Overflow[] => {
    function isActuallyVisible(element: Element): boolean {
      let node: Element | null = element
      while (node !== null) {
        const style = getComputedStyle(node)
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          style.visibility === 'collapse' ||
          style.opacity === '0'
        ) {
          return false
        }
        const rect = node.getBoundingClientRect()
        // Screen-reader text is clipped to a 1px box; neither it nor its
        // descendants occupy visible layout, so they are not overflow.
        if (style.clip !== 'auto' && style.clip !== '' && rect.width <= 1 && rect.height <= 1) {
          return false
        }
        node = node.parentElement
      }
      return true
    }

    const found: Overflow[] = []
    for (const element of document.querySelectorAll('body *')) {
      if (!isActuallyVisible(element)) {
        continue
      }
      for (const rect of element.getClientRects()) {
        if (rect.width === 0) {
          continue
        }
        if (rect.right > width + 1 || rect.left < -1) {
          found.push({
            tag: element.tagName,
            className: element.getAttribute('class') ?? '',
            left: rect.left,
            right: rect.right,
          })
          break
        }
      }
      if (found.length >= 5) {
        break
      }
    }
    return found
  }, viewportWidth)

  expect(offenders).toEqual([])
}

for (const width of VIEWPORTS) {
  test(`layout fits at ${width}px including a long unbroken post`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await expect(page.locator('.post-card').first()).toBeVisible()
    await expectNoHorizontalOverflow(page)

    if (width >= 1280) {
      await expect(page.getByRole('button', { name: 'Boards', exact: true })).toBeHidden()
      await expect(page.locator('#board-panel')).toBeVisible()
      await expect(page.locator('.site-nav')).toHaveCSS('position', 'sticky')
    } else {
      await expect(page.getByRole('button', { name: 'Boards', exact: true })).toBeVisible()
    }

    const longTitle = 'W'.repeat(100)
    await page.getByLabel('Title', { exact: true }).fill(longTitle)
    await page.getByLabel('Content', { exact: true }).fill('M'.repeat(600))
    await page.getByRole('button', { name: 'Post to Announcements', exact: true }).click()
    await expect(page.locator('.post-card').filter({ hasText: longTitle })).toBeVisible()

    await expectNoHorizontalOverflow(page)
  })
}
