import { renderToStaticMarkup } from 'react-dom/server'

import { readFileSync } from 'node:fs'

import { describe, expect, it, vi } from 'vitest'

import { PostFeed } from '../../src/features/posts/PostFeed'
import type { Board } from '../../src/types/board'
import type { Post } from '../../src/types/post'
import { attributeValue, elementContaining, elementsOf } from './helpers/markup'

const CAMPUS: Board = {
  id: '00000000-0000-4000-8000-000000000002',
  slug: 'campus',
  name: 'Campus',
  description: 'Campus news and facilities.',
}

function makePost(overrides: Partial<Post> & Pick<Post, 'mutationId'>): Post {
  return {
    boardId: CAMPUS.id,
    authorLabel: 'GUEST',
    title: 'A post',
    content: 'Body text.',
    tags: [],
    clientCreatedAt: '2026-12-01T10:00:00.000Z',
    syncStatus: null,
    origin: 'local-demo',
    ...overrides,
  }
}

function articleOf(html: string, needle: string): string {
  const article = elementsOf(html, 'article').find((element) => element.includes(needle))
  expect(article, `expected an article containing ${needle} in ${html}`).toBeDefined()
  return article!
}

const noRetry = (): void => {}

describe('PostFeed', () => {
  it('shows loading text while posts load', () => {
    const html = renderToStaticMarkup(
      <PostFeed activeBoard={CAMPUS} posts={[]} loadState="loading" onRetryLoad={noRetry} />,
    )

    expect(html).toContain('Loading posts…')
    expect(html).not.toContain('role="alert"')
  })

  it('shows the error with role="alert" and a Retry button', () => {
    const html = renderToStaticMarkup(
      <PostFeed
        activeBoard={CAMPUS}
        posts={[]}
        loadState="error"
        error={{ kind: 'unavailable', message: 'The posts could not be loaded.' }}
        onRetryLoad={noRetry}
      />,
    )

    expect(html).toContain('role="alert"')
    expect(html).toContain('The posts could not be loaded.')
    expect(html).toContain('>Retry<')
  })

  it('names the active board in the empty state', () => {
    const html = renderToStaticMarkup(
      <PostFeed activeBoard={CAMPUS} posts={[]} loadState="ready" onRetryLoad={noRetry} />,
    )

    expect(html).toContain('No posts yet on Campus.')
  })

  it('labels a seed post as SAMPLE DATA with LOCAL DEMO and no SyncBadge', () => {
    const html = renderToStaticMarkup(
      <PostFeed
        activeBoard={CAMPUS}
        posts={[makePost({ mutationId: 'seed-1', origin: 'mock-seed', syncStatus: null })]}
        loadState="ready"
        onRetryLoad={noRetry}
      />,
    )

    const article = articleOf(html, 'A post')
    expect(article).toContain('SAMPLE DATA')
    expect(article).not.toContain('CREATED LOCALLY')
    expect(article).toContain('LOCAL DEMO')
    expect(article).not.toContain('sync-badge')
  })

  it('renders a SyncBadge for a non-null sync status and CREATED LOCALLY for local-demo', () => {
    const html = renderToStaticMarkup(
      <PostFeed
        activeBoard={CAMPUS}
        posts={[makePost({ mutationId: 'local-1', origin: 'local-demo', syncStatus: 'pending' })]}
        loadState="ready"
        onRetryLoad={noRetry}
      />,
    )

    const article = articleOf(html, 'A post')
    expect(article).toContain('CREATED LOCALLY')
    expect(article).toContain('sync-badge-pending')
    expect(article).toContain('PENDING')
    expect(article).not.toContain('LOCAL DEMO<')
    expect(article).not.toContain('post-local-demo')
  })

  it('offers retry only for failed posts not currently syncing and labels remote posts', () => {
    const html = renderToStaticMarkup(
      <PostFeed
        activeBoard={CAMPUS}
        posts={[
          makePost({ mutationId: 'failed', origin: 'local-demo', title: 'Failed post', syncStatus: 'failed' }),
          makePost({ mutationId: 'retrying', origin: 'local-demo', title: 'Retrying post', syncStatus: 'failed' }),
          makePost({ mutationId: 'remote', origin: 'remote', title: 'Remote post', syncStatus: 'synced' }),
        ]}
        loadState="ready"
        onRetryLoad={noRetry}
        onRetry={noRetry}
        syncingIds={new Set(['retrying'])}
      />,
    )

    expect(articleOf(html, '<h3 class="post-title">Failed post')).toContain('aria-label="Retry syncing Failed post"')
    const retrying = articleOf(html, '<h3 class="post-title">Retrying post')
    expect(retrying).toContain('SYNCING')
    expect(retrying).not.toContain('<button')
    const remote = articleOf(html, '<h3 class="post-title">Remote post')
    expect(remote).toContain('FROM SERVER')
    expect(remote).toContain('SYNCED')
    expect(remote).not.toContain('<button')
  })

  it('shows tags only when present', () => {
    const html = renderToStaticMarkup(
      <PostFeed
        activeBoard={CAMPUS}
        posts={[
          makePost({ mutationId: 'tagged', title: 'Tagged post', tags: ['help', 'urgent'] }),
          makePost({ mutationId: 'untagged', title: 'Untagged post', tags: [] }),
        ]}
        loadState="ready"
        onRetryLoad={noRetry}
      />,
    )

    const tagged = articleOf(html, 'Tagged post')
    expect(tagged).toContain('#help')
    expect(tagged).toContain('#urgent')

    const untagged = articleOf(html, 'Untagged post')
    expect(untagged).not.toContain('post-tags')
  })

  it('renders the timestamp in a time element with a machine-readable datetime', () => {
    const html = renderToStaticMarkup(
      <PostFeed
        activeBoard={CAMPUS}
        posts={[
          makePost({
            mutationId: 'time-1',
            clientCreatedAt: '2026-11-30T08:00:00.000Z',
          }),
        ]}
        loadState="ready"
        onRetryLoad={noRetry}
      />,
    )

    const [time] = elementsOf(html, 'time')
    expect(time).toBeDefined()
    expect(attributeValue(time!, 'datetime')).toBe('2026-11-30T08:00:00.000Z')
    expect(time).toContain('2026-11-30 08:00:00 UTC')
  })

  it('renders markup-looking content as escaped text', () => {
    const html = renderToStaticMarkup(
      <PostFeed
        activeBoard={CAMPUS}
        posts={[
          makePost({
            mutationId: 'xss-1',
            content: '<img src=x onerror=alert(1)>',
          }),
        ]}
        loadState="ready"
        onRetryLoad={noRetry}
      />,
    )

    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('renders newline content inside the post-content element', () => {
    const html = renderToStaticMarkup(
      <PostFeed
        activeBoard={CAMPUS}
        posts={[makePost({ mutationId: 'lines-1', content: 'first line\nsecond line' })]}
        loadState="ready"
        onRetryLoad={noRetry}
      />,
    )

    const content = elementContaining(html, 'p', 'class="post-content"')
    expect(content, 'expected a post-content paragraph').toBeDefined()
    expect(attributeValue(content!, 'class')).toContain('post-content')
    expect(content).toContain('first line\nsecond line')
  })

  it('keeps the post-content wrapping rules in the co-located stylesheet', () => {
    const css = readFileSync(new URL('../../src/features/posts/post-feed.css', import.meta.url), 'utf8')
    const rule = /\.post-content\s*\{([^}]*)\}/.exec(css)

    expect(rule, 'expected a .post-content rule in post-feed.css').not.toBeNull()
    const declarations = rule![1]!
    expect(declarations).toContain('white-space: pre-wrap')
    expect(declarations).toContain('overflow-wrap: anywhere')
  })

  it('renders the newest post first', () => {
    const html = renderToStaticMarkup(
      <PostFeed
        activeBoard={CAMPUS}
        posts={[
          makePost({
            mutationId: 'older',
            title: 'Older post',
            clientCreatedAt: '2026-12-01T10:00:00.000Z',
          }),
          makePost({
            mutationId: 'newer',
            title: 'Newer post',
            clientCreatedAt: '2026-12-01T11:00:00.000Z',
          }),
        ]}
        loadState="ready"
        onRetryLoad={noRetry}
      />,
    )

    expect(html.indexOf('Newer post')).toBeGreaterThan(-1)
    expect(html.indexOf('Newer post')).toBeLessThan(html.indexOf('Older post'))
  })

  it('asks for a board when none is active', () => {
    const html = renderToStaticMarkup(
      <PostFeed activeBoard={null} posts={[]} loadState="ready" onRetryLoad={vi.fn()} />,
    )

    expect(html).toContain('Select a board to read its posts.')
  })
})
