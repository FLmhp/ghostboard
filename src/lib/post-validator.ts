import { z } from 'zod'

export interface PostInput {
  title: string
  content: string
}

export interface ValidPostInput {
  title: string
  content: string
}

export type FieldErrors = Partial<Record<'title' | 'content', string>>

export type ValidationResult =
  | { valid: true; value: ValidPostInput }
  | { valid: false; errors: FieldErrors }

/**
 * Character_Count: Unicode code points after trimming only the start and end.
 * Array.from iterates code points, so astral-plane characters count once and
 * an interior CRLF counts as two code points.
 */
export function countCharacters(value: string): number {
  return Array.from(value.trim()).length
}

const TITLE_LIMIT = 100
const CONTENT_LIMIT = 2000

function boundedText(label: 'Title' | 'Content', limit: number) {
  return z
    .string()
    .trim()
    .superRefine((value, context) => {
      const count = countCharacters(value)
      if (count === 0) {
        context.addIssue({ code: 'custom', message: `${label} is required.` })
        return
      }
      if (count > limit) {
        context.addIssue({
          code: 'custom',
          message: `${label} must be 1-${limit} characters.`,
        })
      }
    })
}

const postInputSchema = z.object({
  title: boundedText('Title', TITLE_LIMIT),
  content: boundedText('Content', CONTENT_LIMIT),
})

export function validatePostInput(input: PostInput): ValidationResult {
  const parsed = postInputSchema.safeParse(input)
  if (parsed.success) {
    return { valid: true, value: parsed.data }
  }

  const errors: FieldErrors = {}
  for (const issue of parsed.error.issues) {
    const field = issue.path[0]
    if (field === 'title' || field === 'content') {
      errors[field] ??= issue.message
    }
  }
  return { valid: false, errors }
}
