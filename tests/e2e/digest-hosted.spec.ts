import { expect, test, type Locator, type Page } from '@playwright/test'

/**
 * Opt-in hosted spec: it needs a Normal_Build preview that was compiled with
 * the real project URL and public anon key (the parent run supplies both).
 *
 * The only intercepted traffic is the digest function route. Auth, sync, and
 * database traffic keep using the real hosted project, so a post created while
 * the digest call is held proves the two paths are independent.
 *
 * Nothing here claims a live model result: every intercepted request is aborted
 * inside this browser session and never reaches the deployed function.
 */
const LIVE_DIGEST = process.env.GHOSTBOARD_E2E_LIVE_DIGEST === '1'
const SUPABASE_URL = process.env.VITE_SUPABASE_URL?.trim() ?? ''
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY?.trim() ?? ''

const DIGEST_PATH = /\/functions\/v1\/digest-posts(?:\?|$)/
const DIGEST_REGION = 'Digest'
const GENERATE_BUTTON = 'Generate digest'
const GENERATING_TEXT = 'Generating digest…'
const LOCAL_FALLBACK_TEXT = 'LOCAL FALLBACK'
const RETRY_BUTTON = 'Retry'

interface CapturedDigestRequest {
  method: string
  url: string
  authorization: string
  body: string
}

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

async function expectLocalFallbackDigest(digest: Locator, expectedSourceTitle: string): Promise<void> {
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

  const sources = digest.getByRole('list', { name: 'Digest sources' })
  const titles = await sources.locator('.digest-source-title').allInnerTexts()
  expect(titles.length).toBeGreaterThan(0)
  expect(titles.map((title) => title.trim())).toContain(expectedSourceTitle)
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

test.describe('hosted digest outage isolation', () => {
  // Playwright does not intercept requests that a controlling service worker
  // forwards; blocking workers keeps the digest route deterministic while the
  // app, Dexie, auth and sync keep using the real hosted project.
  test.use({ serviceWorkers: 'block' })

  test.skip(
    !LIVE_DIGEST,
    'Set GHOSTBOARD_E2E_LIVE_DIGEST=1 with a hosted Supabase project to run this spec.',
  )

  test('a stalled digest request leaves posting usable, then falls back with an explanation and Retry', async ({
    page,
  }) => {
    test.setTimeout(120_000)

    if (SUPABASE_URL === '' || SUPABASE_ANON_KEY === '') {
      throw new Error(
        'GHOSTBOARD_E2E_LIVE_DIGEST=1 requires VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY '
        + 'in the Playwright process environment.',
      )
    }

    const projectHost = new URL(SUPABASE_URL).host
    const captured: CapturedDigestRequest[] = []
    const failureGate = Promise.withResolvers<void>()

    await page.route(DIGEST_PATH, async (route) => {
      const request = route.request()
      if (request.method() !== 'POST') {
        await route.continue()
        return
      }

      const headers = await request.allHeaders()
      captured.push({
        method: request.method(),
        url: request.url(),
        authorization: headers.authorization ?? '',
        body: request.postData() ?? '',
      })

      // Hold the call until the test has created a real post, then fail it at
      // this browser boundary without ever forwarding it to the function.
      await failureGate.promise
      await route.abort('failed')
    })

    await page.goto('/')
    await expect(page.locator('.post-card').first()).toBeVisible()
    await expect(page.getByRole('contentinfo')).toContainText('SYNC ENABLED')

    // A real row that exists before generation starts, so the local fallback
    // must cite it regardless of whether it reads the store before or after the
    // failed hosted call.
    const baselineTitle = `E2E disposable digest baseline ${uniqueSuffix()}`
    await createPost(
      page,
      baselineTitle,
      'Disposable evidence written before a digest request; safe to delete.',
    )

    const digest = digestRegion(page)
    await expect(digest).toBeVisible()
    await ensureDigestExpanded(digest)
    await digest.getByRole('button', { name: GENERATE_BUTTON }).click()

    await expect(digest.getByRole('status')).toHaveText(GENERATING_TEXT)
    await expect.poll(() => captured.length, { timeout: 30_000 }).toBe(1)

    const title = `E2E disposable digest post ${uniqueSuffix()}`
    const content = 'Disposable evidence created during a held digest request; safe to delete.'

    let card: Locator
    try {
      card = await createPost(page, title, content)
      await expect(card.getByText('FAILED', { exact: true })).toHaveCount(0)

      // The post landed while generation was still pending, so the composer
      // never waited on the digest request.
      await expect(digest.getByRole('status')).toHaveText(GENERATING_TEXT)
    } finally {
      failureGate.resolve()
    }

    // The aborted call is a recoverable hosted error: labelled fallback content,
    // a readable explanation, and a Retry affordance.
    await expect(digest.locator('.digest-mode')).toHaveText(LOCAL_FALLBACK_TEXT, {
      timeout: 30_000,
    })
    const error = digest.getByRole('alert')
    await expect(error).toBeVisible()
    const message = error.locator('.digest-error-message')
    await expect(message).toBeVisible()
    const messageText = (await message.innerText()).trim()
    expect(messageText.length).toBeGreaterThan(10)
    expect(messageText).not.toMatch(/^\s*(?:Error|TypeError|FunctionsFetchError)\b/)
    expect(/https?:\/\//.test(messageText)).toBe(false)
    await expectLocalFallbackDigest(digest, baselineTitle)

    const retry = digest.getByRole('button', { name: RETRY_BUTTON, exact: true })
    await expect(retry).toBeEnabled()

    // Request hygiene: the browser only ever called the project's own digest
    // path, with a bearer credential, and the body carries no secret material.
    expect(captured).toHaveLength(1)
    for (const request of captured) {
      expect(request.method).toBe('POST')
      const url = new URL(request.url)
      expect(url.host).toBe(projectHost)
      expect(url.pathname).toBe('/functions/v1/digest-posts')
      // Boolean comparisons keep a failing expectation from echoing credentials.
      expect(/^Bearer \S+$/.test(request.authorization), 'digest call must carry a bearer token').toBe(true)
      expect(request.body.length).toBeLessThan(200)
      expect(request.body.includes(SUPABASE_ANON_KEY), 'request body must not carry credentials').toBe(false)
      expect(request.body.toLowerCase().includes('llm_api_key')).toBe(false)
      expect(request.url.includes('text.pollinations')).toBe(false)
    }

    const visibleText = (await digest.innerText()).trim()
    expect(visibleText.length).toBeGreaterThan(0)
    expect(visibleText.includes(SUPABASE_ANON_KEY), 'digest output must not contain credentials').toBe(false)
    expect(/eyJ[A-Za-z0-9_-]{20,}/.test(visibleText)).toBe(false)
    expect(/LLM_API_KEY|sk-[A-Za-z0-9]{10,}/.test(visibleText)).toBe(false)

    // Retry re-attempts the real hosted route; the intercept aborts it again, so
    // this asserts the retry path, not a live model result.
    await retry.click()
    await expect.poll(() => captured.length, { timeout: 30_000 }).toBe(2)
    await expect(digest.locator('.digest-mode')).toHaveText(LOCAL_FALLBACK_TEXT, {
      timeout: 30_000,
    })
    await expect(digest.getByRole('button', { name: RETRY_BUTTON, exact: true })).toBeEnabled()

    // The post made during the outage is still in the feed and was never lost.
    await expect(page.locator('.post-card').filter({ hasText: title })).toHaveCount(1)
  })
})
