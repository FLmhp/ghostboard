import { expect, test, type Locator, type Page } from '@playwright/test'

async function expectLinkedFieldError(
  page: Page,
  field: Locator,
  message: string,
): Promise<void> {
  const describedBy = await field.getAttribute('aria-describedby')
  expect(describedBy).not.toBeNull()
  const ids = (describedBy ?? '').split(/\s+/).filter(Boolean)
  const texts = await Promise.all(
    ids.map((id) => page.locator(`[id="${id}"]`).textContent()),
  )
  expect(texts.map((text) => text?.trim())).toContain(message)
  await expect(field).toHaveAttribute('aria-invalid', 'true')
}

test('a valid post appears, fields clear, labels show, and the live region names the board', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('.post-card').first()).toBeVisible()

  const title = page.getByLabel('Title', { exact: true })
  const content = page.getByLabel('Content', { exact: true })
  await title.fill('Fresh terminal post')
  await content.fill('Typed in the Playwright session.')

  await page.getByRole('button', { name: 'Post to Announcements', exact: true }).click()

  const card = page.locator('.post-card').filter({ hasText: 'Fresh terminal post' })
  await expect(card).toBeVisible()
  await expect(card.locator('.post-author')).toHaveText('GUEST')
  await expect(card.locator('.post-origin')).toHaveText('CREATED LOCALLY')
  await expect(card.getByText('PENDING', { exact: true })).toBeVisible()
  await expect(page.getByRole('contentinfo')).toContainText('Pending: 1 · Failed: 0')
  await expect(title).toHaveValue('')
  await expect(content).toHaveValue('')
  await expect(page.locator('[aria-live="polite"]')).toContainText(
    'Post added to Announcements.',
  )
})

test('empty and whitespace-only input shows linked errors and adds no post', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.post-card').first()).toBeVisible()

  const title = page.getByLabel('Title', { exact: true })
  const content = page.getByLabel('Content', { exact: true })
  const cards = page.locator('.post-card')
  const before = await cards.count()

  const submit = page.getByRole('button', { name: 'Post to Announcements', exact: true })
  await submit.click()

  await expectLinkedFieldError(page, title, 'Title is required.')
  await expectLinkedFieldError(page, content, 'Content is required.')
  await expect(title).toBeFocused()
  await expect(cards).toHaveCount(before)

  await title.fill('   ')
  await content.fill(' \n\t ')
  await submit.click()

  await expect(page.getByText('Title is required.', { exact: true })).toBeVisible()
  await expect(page.getByText('Content is required.', { exact: true })).toBeVisible()
  await expect(title).toBeFocused()
  await expect(cards).toHaveCount(before)
})

test('an over-limit title shows the limit message and is not added', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.post-card').first()).toBeVisible()

  const overLimit = 'A'.repeat(101)
  await page.getByLabel('Title', { exact: true }).fill(overLimit)
  await page.getByLabel('Content', { exact: true }).fill('Valid content.')
  await page.getByRole('button', { name: 'Post to Announcements', exact: true }).click()

  await expect(page.getByText('Title must be 1-100 characters.', { exact: true })).toBeVisible()
  await expect(page.locator('.composer-counter').nth(0)).toHaveText('101 / 100')
  await expect(page.locator('.post-title').filter({ hasText: overLimit })).toHaveCount(0)
})

test('an unsubmitted draft survives a board switch', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.post-card').first()).toBeVisible()

  await page.getByLabel('Title', { exact: true }).fill('Unfinished thought')
  await page.getByRole('button', { name: 'Campus', exact: true }).click()
  await expect(page.locator('#board-heading')).toHaveText('Campus')
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('')

  await page.getByRole('button', { name: 'Announcements', exact: true }).click()
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Unfinished thought')
})

test('counters use code points and the inputs have no maxlength', async ({ page }) => {
  await page.goto('/')

  const title = page.getByLabel('Title', { exact: true })
  const content = page.getByLabel('Content', { exact: true })
  expect(await title.getAttribute('maxlength')).toBeNull()
  expect(await content.getAttribute('maxlength')).toBeNull()

  const counters = page.locator('.composer-counter')
  await title.fill('😀😀😀')
  await expect(counters.nth(0)).toHaveText('3 / 100')
  await expect(counters.nth(1)).toHaveText('0 / 2000')

  await content.fill('😀\n😀')
  await expect(counters.nth(1)).toHaveText('3 / 2000')
})

test('post content with a newline renders two pre-wrapped lines', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.post-card').first()).toBeVisible()

  await page.getByLabel('Title', { exact: true }).fill('Two line note')
  await page.getByLabel('Content', { exact: true }).fill('alpha\nbeta')
  await page.getByRole('button', { name: 'Post to Announcements', exact: true }).click()

  const card = page.locator('.post-card').filter({ hasText: 'Two line note' })
  await expect(card).toBeVisible()

  const rendered = await card.locator('.post-content').evaluate((element) => {
    const style = getComputedStyle(element)
    const lineHeight = Number.parseFloat(style.lineHeight)
    return {
      text: element.textContent,
      whiteSpace: style.whiteSpace,
      lines: Math.round(element.getBoundingClientRect().height / lineHeight),
    }
  })

  expect(rendered.text).toBe('alpha\nbeta')
  expect(rendered.whiteSpace).toBe('pre-wrap')
  expect(rendered.lines).toBe(2)
})
