import { DIGEST_MAX_MODEL_OUTPUT_CHARS, modelDigestSchema } from './digest-schema.ts'
import type { ModelDigest } from './digest-schema.ts'

export const PROVIDER_TIMEOUT_MS = 20_000
export const MAX_PROVIDER_RESPONSE_BYTES = 64 * 1024
const DEFAULT_BASE_URL = 'https://api.openai.com/v1'
const DEFAULT_MODEL = 'gpt-4o-mini'
const POLLINATIONS_ENDPOINT = 'https://text.pollinations.ai/openai'
const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/

export interface ProviderEnv {
  LLM_API_KEY?: string
  LLM_API_BASE_URL?: string
  LLM_MODEL?: string
}

export type ProviderPlan =
  | {
      kind: 'configured'
      endpoint: string
      model: string
      apiKey: string
      omitResponseFormat: boolean
      disableThinking: boolean
    }
  | { kind: 'pollinations'; endpoint: string; model: 'openai'; modelLabel: 'pollinations/openai' }
  | { kind: 'misconfigured'; reason: 'invalid_base_url' | 'insecure_base_url' | 'invalid_model' }

export type ProviderFailureReason =
  | 'misconfigured'
  | 'timeout'
  | 'network'
  | 'http_error'
  | 'http_rate_limited'
  | 'invalid_response'
  | 'invalid_output'

export type ProviderOutcome =
  | { ok: true; digest: ModelDigest; model: string }
  | { ok: false; reason: ProviderFailureReason }

export interface PromptPayload {
  system: string
  user: string
}

function supportsThinking(model: string): boolean {
  return /^glm-(?:4\.[5-9]|[5-9])(?:[.-]|$)/i.test(model)
}

/**
 * Resolve the provider chain. A configured key is only ever sent to the
 * configured HTTPS base URL; when that configuration is unusable we fail over
 * to the local fallback rather than to an unconfigured third party.
 */
export function planProvider(env: ProviderEnv): ProviderPlan {
  const apiKey = (env.LLM_API_KEY ?? '').trim()
  if (apiKey === '') {
    return {
      kind: 'pollinations',
      endpoint: POLLINATIONS_ENDPOINT,
      model: 'openai',
      modelLabel: 'pollinations/openai',
    }
  }

  const model = (env.LLM_MODEL ?? '').trim() || DEFAULT_MODEL
  if (!MODEL_PATTERN.test(model)) return { kind: 'misconfigured', reason: 'invalid_model' }

  const rawBase = (env.LLM_API_BASE_URL ?? '').trim() || DEFAULT_BASE_URL
  let base: URL
  try {
    base = new URL(rawBase)
  } catch {
    return { kind: 'misconfigured', reason: 'invalid_base_url' }
  }
  if (base.protocol !== 'https:') return { kind: 'misconfigured', reason: 'insecure_base_url' }
  if (base.username || base.password || base.search || base.hash) {
    return { kind: 'misconfigured', reason: 'invalid_base_url' }
  }
  const host = base.hostname.toLowerCase()
  // A configured secret must never be sent to the no-key fallback provider,
  // even when the base URL was misconfigured to point at it.
  if (host === 'pollinations.ai' || host.endsWith('.pollinations.ai')) {
    return { kind: 'misconfigured', reason: 'invalid_base_url' }
  }

  base.pathname = `${base.pathname.replace(/\/+$/, '')}/chat/completions`
  const isBigModel = host === 'bigmodel.cn' || host.endsWith('.bigmodel.cn')
  const isGlm = /^glm/i.test(model)

  return {
    kind: 'configured',
    endpoint: base.toString(),
    model,
    apiKey,
    // BigModel's GLM chat contract does not accept response_format for the
    // selected model, so JSON is requested in the prompt and validated here.
    omitResponseFormat: isBigModel && isGlm,
    disableThinking: isBigModel && isGlm && supportsThinking(model),
  }
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string | null> {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}

function extractMessageContent(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object' || !('choices' in payload)) return null
  const choices = payload.choices
  if (!Array.isArray(choices) || choices.length === 0) return null
  const first = choices[0]
  if (!first || typeof first !== 'object' || !('message' in first)) return null
  const message = first.message
  if (!message || typeof message !== 'object' || !('content' in message)) return null
  const content = message.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return null
  const parts: string[] = []
  for (const part of content) {
    if (typeof part === 'string') parts.push(part)
    else if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') {
      parts.push(part.text)
    }
  }
  return parts.join('')
}

/** Validate an untrusted provider message as the ref-based digest contract. */
export function parseDigestContent(content: string): ModelDigest | null {
  if (content.length > DIGEST_MAX_MODEL_OUTPUT_CHARS) return null

  let text = content.trim()
  if (text.startsWith('```')) {
    const fenced = /^```(?:json)?[ \t]*\r?\n?([\s\S]*?)\r?\n?```$/i.exec(text)
    if (!fenced) return null
    text = fenced[1].trim()
  }
  if (!text.startsWith('{') || !text.endsWith('}')) return null

  try {
    const parsed = modelDigestSchema.safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

function isTimeout(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const name = (error as { name?: unknown }).name
  return name === 'TimeoutError' || name === 'AbortError'
}

export async function requestDigest(
  plan: ProviderPlan,
  prompt: PromptPayload,
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderOutcome> {
  if (plan.kind === 'misconfigured') return { ok: false, reason: 'misconfigured' }

  const body: Record<string, unknown> = {
    model: plan.model,
    messages: [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user },
    ],
    temperature: 0.2,
    max_tokens: 1_200,
    stream: false,
  }

  if (plan.kind === 'configured') {
    if (plan.disableThinking) body.thinking = { type: 'disabled' }
    if (!plan.omitResponseFormat) body.response_format = { type: 'json_object' }
  } else {
    body.response_format = { type: 'json_object' }
  }

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json',
  }
  if (plan.kind === 'configured') headers.authorization = `Bearer ${plan.apiKey}`

  let response: Response
  try {
    response = await fetchImpl(plan.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    })
  } catch (error) {
    return { ok: false, reason: isTimeout(error) ? 'timeout' : 'network' }
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    return { ok: false, reason: response.status === 429 ? 'http_rate_limited' : 'http_error' }
  }

  let text: string | null
  try {
    text = await readBoundedText(response, MAX_PROVIDER_RESPONSE_BYTES)
  } catch (error) {
    return { ok: false, reason: isTimeout(error) ? 'timeout' : 'invalid_response' }
  }
  if (text === null) return { ok: false, reason: 'invalid_response' }

  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'invalid_response' }
  }

  const content = extractMessageContent(payload)
  if (content === null) return { ok: false, reason: 'invalid_response' }
  const digest = parseDigestContent(content)
  if (!digest) return { ok: false, reason: 'invalid_output' }
  const model = plan.kind === 'pollinations' ? plan.modelLabel : plan.model
  return { ok: true, digest, model }
}
