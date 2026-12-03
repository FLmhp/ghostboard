// deno-lint-ignore-file no-import-prefix
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0'

import { buildExtractiveDigest } from '../_shared/digest-fallback.ts'
import { CORS_HEADERS, DigestRequestError, jsonResponse, readJsonBody } from '../_shared/digest-http.ts'
import {
  DIGEST_DEFAULT_LIMIT,
  DIGEST_MAX_BODY_BYTES,
  DIGEST_RATE_LIMIT_SQLSTATE,
  digestErrorSchema,
  digestRequestSchema,
  digestSuccessSchema,
  postRowSchema,
} from '../_shared/digest-schema.ts'
import type { Digest, DigestPostRow } from '../_shared/digest-schema.ts'
import { buildDigestPrompt } from '../_shared/digest-prompt.ts'
import { planProvider, requestDigest } from '../_shared/digest-provider.ts'
import { resolveDigestSources, mapSourceRefs } from '../_shared/digest-sources.ts'

const POST_COLUMNS = 'mutation_id,title,content,tags,client_created_at'
const SUPABASE_QUERY_BUDGET_MS = 8_000

function readPublicKey(): string | undefined {
  const keys = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')
  if (keys) {
    try {
      const key: unknown = JSON.parse(keys)?.default
      if (typeof key === 'string' && key.trim()) return key.trim()
    } catch {
      // During transition, local and legacy hosted projects use the anon key.
    }
  }
  return Deno.env.get('SUPABASE_ANON_KEY')?.trim()
}

function errorResponse(status: number, code: string, message: string): Response {
  const checked = digestErrorSchema.safeParse({ ok: false, error: { code, message } })
  return jsonResponse(
    status,
    checked.success
      ? checked.data
      : { ok: false, error: { code: 'server_error', message: 'Digest generation failed.' } },
  )
}

function bearerToken(header: string | null): string | null {
  if (!header) return null
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim())
  return match ? match[1] : null
}

function parsePostRows(data: unknown): DigestPostRow[] {
  if (!Array.isArray(data)) return []
  const rows: DigestPostRow[] = []
  for (const candidate of data) {
    const parsed = postRowSchema.safeParse(candidate)
    if (parsed.success) rows.push(parsed.data)
  }
  return rows
}

function successResponse(
  digest: Digest,
  mode: 'llm' | 'local-fallback',
  model: string | undefined,
  rows: readonly DigestPostRow[],
): Response {
  const resolved = resolveDigestSources(digest, rows)

  const envelope = {
    ok: true as const,
    digest: resolved.digest,
    generatedAt: new Date().toISOString(),
    mode,
    ...(model ? { model } : {}),
    sources: resolved.sources,
  }
  const checked = digestSuccessSchema.safeParse(envelope)
  if (!checked.success) {
    console.error('digest_envelope_invalid')
    return errorResponse(500, 'server_error', 'Digest generation failed.')
  }
  return jsonResponse(200, checked.data)
}

export async function handleDigestRequest(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS })
  }
  if (req.method !== 'POST') {
    return jsonResponse(
      405,
      { ok: false, error: { code: 'method_not_allowed', message: 'Use POST.' } },
      { allow: 'POST, OPTIONS' },
    )
  }

  let body: unknown
  try {
    body = await readJsonBody(req, DIGEST_MAX_BODY_BYTES)
  } catch (error) {
    if (error instanceof DigestRequestError) {
      return errorResponse(error.status, error.code, error.message)
    }
    console.error('digest_body_invalid')
    return errorResponse(400, 'invalid_request', 'Request body is invalid.')
  }

  const parsedBody = digestRequestSchema.safeParse(body)
  if (!parsedBody.success) {
    return errorResponse(400, 'invalid_request', 'Send an empty body or {"limit": 30-50}.')
  }
  const limit = parsedBody.data.limit ?? DIGEST_DEFAULT_LIMIT

  const token = bearerToken(req.headers.get('authorization'))
  if (!token) {
    return errorResponse(401, 'unauthorized', 'A valid anonymous session is required.')
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim()
  const publicKey = readPublicKey()
  if (!supabaseUrl || !publicKey) {
    console.error('digest_supabase_env_missing')
    return errorResponse(503, 'unavailable', 'Digest service is temporarily unavailable.')
  }
  if (token === publicKey) {
    return errorResponse(401, 'unauthorized', 'A valid anonymous session is required.')
  }

  let client: SupabaseClient
  const deadline = AbortSignal.timeout(SUPABASE_QUERY_BUDGET_MS)
  try {
    client = createClient(supabaseUrl, publicKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        headers: { Authorization: `Bearer ${token}` },
        fetch: (input, init) => fetch(input, {
          ...init,
          signal: init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline,
        }),
      },
    })
  } catch {
    console.error('digest_supabase_client_failed')
    return errorResponse(503, 'unavailable', 'Digest service is temporarily unavailable.')
  }

  // The gateway is configured with --no-verify-jwt, so the handler verifies the
  // bearer token itself before touching the rate-limit RPC.
  try {
    const { data: userData, error: userError } = await client.auth.getUser(token)
    if (userError) {
      const status = userError.status ?? 0
      if (userError.name === 'AuthRetryableFetchError' || status === 0 || status >= 500) {
        console.error('digest_auth_unavailable')
        return errorResponse(503, 'unavailable', 'Digest service is temporarily unavailable.')
      }
      return errorResponse(401, 'unauthorized', 'A valid anonymous session is required.')
    }
    if (!userData.user) {
      return errorResponse(401, 'unauthorized', 'A valid anonymous session is required.')
    }
  } catch {
    console.error('digest_auth_unavailable')
    return errorResponse(503, 'unavailable', 'Digest service is temporarily unavailable.')
  }

  try {
    const { error: claimError } = await client.rpc('claim_digest_slot')
    if (claimError) {
      if (claimError.code === DIGEST_RATE_LIMIT_SQLSTATE) {
        return errorResponse(429, 'rate_limited', 'Too many digest requests. Try again in a minute.')
      }
      if (claimError.code === '28000') {
        return errorResponse(401, 'unauthorized', 'A valid anonymous session is required.')
      }
      console.error('digest_claim_failed')
      return errorResponse(503, 'unavailable', 'Digest service is temporarily unavailable.')
    }
  } catch {
    console.error('digest_claim_failed')
    return errorResponse(503, 'unavailable', 'Digest service is temporarily unavailable.')
  }

  let rows: DigestPostRow[]
  try {
    const { data, error } = await client
      .from('posts')
      .select(POST_COLUMNS)
      .order('server_created_at', { ascending: false })
      .order('mutation_id', { ascending: true })
      .limit(limit)
    if (error) {
      console.error('digest_posts_query_failed')
      return errorResponse(503, 'unavailable', 'Digest service is temporarily unavailable.')
    }
    rows = parsePostRows(data)
  } catch {
    console.error('digest_posts_query_failed')
    return errorResponse(503, 'unavailable', 'Digest service is temporarily unavailable.')
  }

  const prompt = buildDigestPrompt(rows)
  const plan = planProvider({
    LLM_API_KEY: Deno.env.get('LLM_API_KEY'),
    LLM_API_BASE_URL: Deno.env.get('LLM_API_BASE_URL'),
    LLM_MODEL: Deno.env.get('LLM_MODEL'),
  })

  const outcome = await requestDigest(plan, prompt)

  let digest: Digest | null = null
  let mode: 'llm' | 'local-fallback' = 'local-fallback'
  let model: string | undefined

  if (outcome.ok) {
    const ids = mapSourceRefs(outcome.digest.sourceRefs, prompt.refs)
    if (ids.length > 0 || prompt.posts.length === 0) {
      digest = {
        important: outcome.digest.important,
        events: outcome.digest.events,
        topics: outcome.digest.topics,
        priority: outcome.digest.priority,
        sourceMutationIds: ids,
      }
      mode = 'llm'
      model = outcome.model
    } else {
      console.error('digest_provider_ungrounded')
    }
  } else if (outcome.reason !== 'misconfigured') {
    console.error(`digest_provider_fallback:${outcome.reason}`)
  }

  if (!digest) digest = buildExtractiveDigest(prompt.posts)
  return successResponse(digest, mode, model, prompt.posts)
}

Deno.serve(handleDigestRequest)
