import { z } from 'zod'

/**
 * Client-owned copy of the digest contract. The Edge Function keeps its own
 * copy under `supabase/functions/_shared`; importing Deno sources into the
 * browser bundle would couple the two runtimes.
 */
export const DIGEST_LIMITS = Object.freeze({
  important: 5,
  events: 5,
  topics: 8,
  sources: 20,
  itemLength: 200,
  topicLength: 60,
})

export const digestUuidSchema = z.uuid()

export const digestSchema = z.object({
  important: z.array(z.string().max(DIGEST_LIMITS.itemLength)).max(DIGEST_LIMITS.important),
  events: z.array(z.string().max(DIGEST_LIMITS.itemLength)).max(DIGEST_LIMITS.events),
  topics: z.array(z.string().max(DIGEST_LIMITS.topicLength)).max(DIGEST_LIMITS.topics),
  priority: z.enum(['low', 'medium', 'high']),
  sourceMutationIds: z.array(digestUuidSchema).max(DIGEST_LIMITS.sources),
})

export const digestSourceSchema = z.object({
  mutationId: digestUuidSchema,
  // Derived by the server from the post row, never written by the model.
  title: z.string().min(1).max(200),
})

export const digestSuccessSchema = z.object({
  ok: z.literal(true),
  digest: digestSchema,
  generatedAt: z.iso.datetime(),
  mode: z.enum(['llm', 'local-fallback']),
  model: z.string().min(1).max(100).optional(),
  sources: z.array(digestSourceSchema).max(DIGEST_LIMITS.sources),
})

export const digestErrorResponseSchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: z.string().min(1).max(64),
    message: z.string().min(1).max(200),
  }),
})

const digestUnionSchema = z.discriminatedUnion('ok', [
  digestSuccessSchema,
  digestErrorResponseSchema,
])

/**
 * Sources must be one-for-one aligned with the digest's IDs: a hosted result
 * that cites anything else is discarded rather than displayed.
 */
export const digestResponseSchema = digestUnionSchema.superRefine((value, ctx) => {
  if (!value.ok) {
    return
  }
  if ((value.mode === 'llm') !== (value.model !== undefined)) {
    ctx.addIssue({
      code: 'custom',
      path: ['model'],
      message: 'Only a model-generated digest supplies a model name.',
    })
  }

  const ids = value.digest.sourceMutationIds
  const seen = new Set<string>()
  for (const [index, id] of ids.entries()) {
    if (seen.has(id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['digest', 'sourceMutationIds', index],
        message: 'Source identifiers must be unique.',
      })
    }
    seen.add(id)
  }

  if (value.sources.length !== ids.length) {
    ctx.addIssue({
      code: 'custom',
      path: ['sources'],
      message: 'Sources must match the digest identifiers one for one.',
    })
    return
  }

  for (const [index, source] of value.sources.entries()) {
    if (source.mutationId !== ids[index]) {
      ctx.addIssue({
        code: 'custom',
        path: ['sources', index, 'mutationId'],
        message: 'Source order must match the digest identifiers.',
      })
    }
  }
})

export type Digest = z.infer<typeof digestSchema>
export type DigestSource = z.infer<typeof digestSourceSchema>
export type DigestSuccess = z.infer<typeof digestSuccessSchema>
export type DigestErrorResponse = z.infer<typeof digestErrorResponseSchema>
export type DigestResponse = z.infer<typeof digestResponseSchema>
export type DigestMode = DigestSuccess['mode']
