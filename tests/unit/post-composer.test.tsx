import { renderToStaticMarkup } from 'react-dom/server'

import { describe, expect, it, vi } from 'vitest'

import { PostComposer } from '../../src/features/posts/PostComposer'
import type { ComposerStatus } from '../../src/features/posts/composer-status'
import type { Board } from '../../src/types/board'
import type { FieldErrors } from '../../src/lib/post-validator'
import {
  attributeValue,
  elementContaining,
  elementsOf,
  openingTag,
  openingTagsOf,
} from './helpers/markup'

const CAMPUS: Board = {
  id: 'board-campus',
  slug: 'campus',
  name: 'Campus',
  description: 'Campus news and facilities.',
}

const TITLE_ID = 'composer-title-board-campus'
const CONTENT_ID = 'composer-content-board-campus'
const TITLE_ERROR_ID = `${TITLE_ID}-error`
const CONTENT_ERROR_ID = `${CONTENT_ID}-error`

const IDLE: ComposerStatus = { submitting: false, fieldErrors: {} }

interface RenderOptions {
  draft?: { title: string; content: string }
  status?: ComposerStatus
}

function renderComposer({ draft, status }: RenderOptions = {}): string {
  return renderToStaticMarkup(
    <PostComposer
      activeBoard={CAMPUS}
      draft={draft ?? { title: '', content: '' }}
      onDraftChange={vi.fn()}
      onInvalid={vi.fn()}
      onSubmit={vi.fn(async () => {})}
      status={status ?? IDLE}
    />,
  )
}

function inputWithId(html: string, id: string): string {
  const input = openingTagsOf(html, 'input').find(
    (element) => attributeValue(element, 'id') === id,
  )
  expect(input, `expected an input with id ${id} in ${html}`).toBeDefined()
  return input!
}

function textareaWithId(html: string, id: string): string {
  const textarea = elementsOf(html, 'textarea').find(
    (element) => attributeValue(element, 'id') === id,
  )
  expect(textarea, `expected a textarea with id ${id} in ${html}`).toBeDefined()
  return textarea!
}

function describedByIds(element: string): string[] {
  return (attributeValue(element, 'aria-describedby') ?? '').split(/\s+/).filter(Boolean)
}

describe('PostComposer', () => {
  it('associates each visible label with its field', () => {
    const html = renderComposer()

    const titleLabel = elementContaining(html, 'label', '>Title<')
    expect(titleLabel).toBeDefined()
    expect(attributeValue(titleLabel!, 'for')).toBe(TITLE_ID)

    const contentLabel = elementContaining(html, 'label', '>Content<')
    expect(contentLabel).toBeDefined()
    expect(attributeValue(contentLabel!, 'for')).toBe(CONTENT_ID)

    expect(html).toContain('New post on Campus')
  })

  it('names the submit button after the active board', () => {
    const html = renderComposer()
    const [submit] = elementsOf(html, 'button')

    expect(submit).toBeDefined()
    expect(submit).toContain('Post to Campus')
    expect(openingTag(submit!)).toContain('type="submit"')
  })

  it('links a title field error with aria-describedby to the matching field', () => {
    const fieldErrors: FieldErrors = { title: 'Title is required.' }
    const html = renderComposer({ status: { submitting: false, fieldErrors } })

    const input = inputWithId(html, TITLE_ID)
    expect(describedByIds(input)).toContain(TITLE_ERROR_ID)
    expect(openingTag(input)).toContain('aria-invalid="true"')

    const error = elementContaining(html, 'span', 'Title is required.')
    expect(error).toBeDefined()
    expect(attributeValue(error!, 'id')).toBe(TITLE_ERROR_ID)

    expect(describedByIds(textareaWithId(html, CONTENT_ID))).not.toContain(TITLE_ERROR_ID)
  })

  it('links a content field error with aria-describedby to the matching field', () => {
    const fieldErrors: FieldErrors = { content: 'Content is required.' }
    const html = renderComposer({ status: { submitting: false, fieldErrors } })

    const textarea = textareaWithId(html, CONTENT_ID)
    expect(describedByIds(textarea)).toContain(CONTENT_ERROR_ID)
    expect(openingTag(textarea)).toContain('aria-invalid="true"')

    const error = elementContaining(html, 'span', 'Content is required.')
    expect(error).toBeDefined()
    expect(attributeValue(error!, 'id')).toBe(CONTENT_ERROR_ID)

    expect(describedByIds(inputWithId(html, TITLE_ID))).not.toContain(CONTENT_ERROR_ID)
  })

  it('shows a submitting indicator and disables the submit button', () => {
    const html = renderComposer({ status: { submitting: true, fieldErrors: {} } })
    const [submit] = elementsOf(html, 'button')

    expect(submit).toContain('Submitting…')
    expect(openingTag(submit!)).toContain('disabled')
    expect(html).not.toContain('Post to Campus')
  })

  it('reports a non-field submit error while keeping the entered values', () => {
    const html = renderComposer({
      draft: { title: 'Draft title', content: 'Draft body' },
      status: { submitting: false, fieldErrors: {}, submitError: 'The network is unavailable.' },
    })

    const alert = elementContaining(html, 'p', 'role="alert"')
    expect(alert).toBeDefined()
    expect(alert).toContain('Post was not created.')
    expect(alert).toContain('The network is unavailable.')

    expect(attributeValue(inputWithId(html, TITLE_ID), 'value')).toBe('Draft title')
    expect(textareaWithId(html, CONTENT_ID)).toContain('Draft body')
  })

  it('counts characters as code points, not UTF-16 units', () => {
    const emoji = '\u{1f600}'.repeat(3)
    const html = renderComposer({ draft: { title: emoji, content: emoji } })

    expect(html).toContain('3 / 100')
    expect(html).toContain('3 / 2000')
    expect(html).not.toContain('6 / 100')
    expect(html).not.toContain('6 / 2000')
  })

  it('sets no maxlength attribute on the title input or the content textarea', () => {
    const html = renderComposer({
      draft: { title: 'Title', content: 'Content' },
      status: { submitting: false, fieldErrors: {}, submitError: 'Boom.' },
    })

    expect(html).not.toMatch(/\bmaxlength\b/i)
  })
})
