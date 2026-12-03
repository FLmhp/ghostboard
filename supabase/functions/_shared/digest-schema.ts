// deno-lint-ignore-file no-import-prefix
import { z } from 'npm:zod@4.6.7'

/**
 * Shared bounds for the digest endpoint. The client owns an independent copy
 * of the response schema; these constants only govern the server.
 */
export const DIGEST_DEFAULT_LIMIT = 40
export const DIGEST_MIN_LIMIT = 30
export const DIGEST_MAX_LIMIT = 50
export const DIGEST_MAX_BODY_BYTES = 1_024
export const DIGEST_MAX_PROMPT_CHARS = 12_000
export const DIGEST_MAX_POST_BODY_CHARS = 500
export const DIGEST_MAX_MODEL_OUTPUT_CHARS = 16_384
export const DIGEST_MAX_SOURCES = 20
export const DIGEST_RATE_LIMIT_SQLSTATE = '54000'

export const digestRequestSchema = z
  .object({
    limit: z
      .number()
      .int()
      .min(DIGEST_MIN_LIMIT)
      .max(DIGEST_MAX_LIMIT)
      .optional(),
  })
  .strict()

export const digestSchema = z.object({
  important: z.array(z.string().max(200)).max(5),
  events: z.array(z.string().max(200)).max(5),
  topics: z.array(z.string().max(60)).max(8),
  priority: z.enum(['low', 'medium', 'high']),
  sourceMutationIds: z.array(z.string().uuid()).max(DIGEST_MAX_SOURCES),
})

/**
 * The model never sees database ids. It returns opaque `p1`-style refs that
 * the server maps back to the actual supplied rows.
 */
export const modelDigestSchema = z
  .object({
    important: z.array(z.string().max(200)).max(5),
    events: z.array(z.string().max(200)).max(5),
    topics: z.array(z.string().max(60)).max(8),
    priority: z.enum(['low', 'medium', 'high']),
    sourceRefs: z.array(z.string().regex(/^p[1-9][0-9]?$/i)).max(DIGEST_MAX_SOURCES),
  })
  .strict()

export const postRowSchema = z.object({
  mutation_id: z.string().uuid(),
  title: z.string().min(1).max(200),
  content: z.string(),
  tags: z.array(z.string().max(200)).max(5),
  client_created_at: z.string().min(1).max(64),
})

export const digestSourceSchema = z.object({
  mutationId: z.string().uuid(),
  title: z.string().min(1).max(200),
})

export const digestSuccessSchema = z
  .object({
    ok: z.literal(true),
    digest: digestSchema,
    generatedAt: z.iso.datetime(),
    mode: z.enum(['llm', 'local-fallback']),
    model: z.string().min(1).max(100).optional(),
    sources: z.array(digestSourceSchema).max(DIGEST_MAX_SOURCES),
  })
  .strict()
  .refine(({ digest, sources, mode, model }) => {
    const ids = digest.sourceMutationIds
    return (mode === 'llm') === (model !== undefined)
      && new Set(ids).size === ids.length
      && sources.length === ids.length
      && sources.every((source, index) => source.mutationId === ids[index])
  })

export const digestErrorSchema = z
  .object({
    ok: z.literal(false),
    error: z
      .object({
        code: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
        message: z.string().min(1).max(200),
      })
      .strict(),
  })
  .strict()

export type Digest = z.infer<typeof digestSchema>
export type ModelDigest = z.infer<typeof modelDigestSchema>
export type DigestPostRow = z.infer<typeof postRowSchema>
export type DigestSource = z.infer<typeof digestSourceSchema>
export type DigestMode = 'llm' | 'local-fallback'
export type DigestSuccess = z.infer<typeof digestSuccessSchema>
export type DigestError = z.infer<typeof digestErrorSchema>
