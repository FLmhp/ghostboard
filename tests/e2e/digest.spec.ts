import { expect, test, type Locator, type Page } from '@playwright/test'

/**
 * Normal_Build runs the Dexie repository, so the Digest region is rendered and
 * generation never needs a provider. These assertions are consumer-visible only:
 * no source text, no internal module names.
 */
const DIGEST_REGION = 'Digest'
const GENERATE_BUTTON = 'Generate digest'
const LOCAL_FALLBACK_TEXT = 'LOCAL FALLBACK'

function digestRegion(page: Page): Locator {
  return page.getByRole('region', { name: DIGEST_REGION })
}

/** The panel collapses on narrow layouts; a test needs the body expanded. */
async function ensureDigestExpanded(digest: Locator): Promise<void> {
  const toggle = digest.locator('button.digest-toggle')
  if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === 'false') {
    await toggle.click()
  }
  await expect(digest.locator('#digest-body')).toBeVisible()
}

async function expectLocalFallbackDigest(digest: Locator, newestSourceTitle: string): Promise<void> {
  const mode = digest.locator('.digest-mode')
  await expect(mode).toHaveText(LOCAL_FALLBACK_TEXT)
  await expect(mode).toHaveAttribute('data-mode', 'local-fallback')

  await expect(digest.getByRole('heading', { name: 'IMPORTANT', exact: true })).toBeVisible()
  await expect(digest.getByRole('heading', { name: 'EVENTS', exact: true })).toBeVisible()
  await expect(digest.getByRole('heading', { name: 'TOPICS', exact: true })).toBeVisible()

  const priority = digest.locator('.digest-priority')
  await expect(priority).toHaveText(/^PRIORITY (?:LOW|MEDIUM|HIGH)$/)
  await expect(priority).toHaveAttribute('data-priority', /^(?:low|medium|high)$/)

  const generatedAt = digest.locator('time.digest-generated-at')
  await expect(generatedAt).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
  await expect(generatedAt).toHaveText(/^Generated \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC$/)

  // Sources come from stored posts, newest first, so the post created just
  // before generating is the first cited title — never a model-invented one.
  const sources = digest.getByRole('list', { name: 'Digest sources' })
  await expect(sources.locator('.digest-source-title').first()).toHaveText(newestSourceTitle)
}

function uniqueSuffix(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

async function createPost(page: Page, title: string, content: string): Promise<Locator> {
  await page.getByLabel('Title', { exact: true }).fill(title)
  await page.getByLabel('Content', { exact: true }).fill(content)
  await page.getByRole('button', { name: 'Post to Announcements', exact: true }).click()

  const card = page.locator('.post-card').filter({ hasText: title })
  await expect(card).toHaveCount(1)
  return card
}

test('an offline digest is labelled local and cites a real persisted post', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await expect(page.locator('.post-card').first()).toBeVisible()

  const title = `Digest source ${uniqueSuffix()}`
  const card = await createPost(
    page,
    title,
    'Urgent: the campus network migration deadline is Friday. The help desk has the sign-up sheet.',
  )
  await expect(card.locator('.post-title')).toHaveText(title)

  await context.setOffline(true)
  await expect(page.getByText('OFFLINE', { exact: true })).toBeVisible()

  const digest = digestRegion(page)
  await expect(digest).toBeVisible()
  await ensureDigestExpanded(digest)
  await digest.getByRole('button', { name: GENERATE_BUTTON }).click()

  // No backend is configured for this build, so the labelled fallback is the
  // normal outcome, not an error state.
  await expectLocalFallbackDigest(digest, title)
  await expect(digest.getByRole('alert')).toHaveCount(0)
  await expect(digest.locator('button.digest-retry')).toHaveCount(0)
  await expect(digest.getByRole('status')).toHaveCount(0)

  await context.setOffline(false)
  await expect(page.getByText('ONLINE', { exact: true })).toBeVisible()
})

test('posting and the connectivity indicator stay usable while a digest generates', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await expect(page.locator('.post-card').first()).toBeVisible()

  const digest = digestRegion(page)
  await expect(digest).toBeVisible()
  await ensureDigestExpanded(digest)

  const generate = digest.getByRole('button', { name: GENERATE_BUTTON })
  await expect(generate).toBeEnabled()
  await generate.click()

  // Generation must not own the composer or the connectivity state.
  await context.setOffline(true)
  await expect(page.getByText('OFFLINE', { exact: true })).toBeVisible()

  const title = `Digest concurrency ${uniqueSuffix()}`
  const card = await createPost(
    page,
    title,
    'Written while the digest was still being produced.',
  )
  await expect(card.getByText('PENDING', { exact: true })).toBeVisible()

  await expect(digest.locator('.digest-mode')).toHaveText(LOCAL_FALLBACK_TEXT)
  await expect(generate).toBeEnabled()
  await expect(digest.getByRole('status')).toHaveCount(0)

  await context.setOffline(false)
  await expect(page.getByText('ONLINE', { exact: true })).toBeVisible()
})
