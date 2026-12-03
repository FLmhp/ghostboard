export const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers':
    'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'access-control-max-age': '86400',
}

export class DigestRequestError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'DigestRequestError'
    this.status = status
    this.code = code
  }
}

export function jsonResponse(
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  })
}

/**
 * Read a JSON body with a hard byte ceiling. An absent or whitespace-only body
 * is treated as an empty object; malformed JSON or invalid UTF-8 is a 400.
 */
export async function readJsonBody(req: Request, maxBytes: number): Promise<unknown> {
  const declared = req.headers.get('content-length')
  if (declared !== null) {
    const length = Number(declared)
    if (!Number.isFinite(length) || length < 0) {
      throw new DigestRequestError(400, 'invalid_request', 'Request body is invalid.')
    }
    if (length > maxBytes) {
      throw new DigestRequestError(413, 'request_too_large', 'Request body is too large.')
    }
  }

  if (!req.body) return {}

  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new DigestRequestError(413, 'request_too_large', 'Request body is too large.')
    }
    chunks.push(value)
  }
  if (total === 0) return {}

  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }

  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new DigestRequestError(400, 'invalid_request', 'Request body must be valid UTF-8 JSON.')
  }
  if (text.trim() === '') return {}

  try {
    return JSON.parse(text)
  } catch {
    throw new DigestRequestError(400, 'invalid_request', 'Request body must be valid JSON.')
  }
}
