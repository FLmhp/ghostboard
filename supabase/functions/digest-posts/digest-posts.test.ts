import { strict as assert } from 'node:assert'

import { buildExtractiveDigest } from '../_shared/digest-fallback.ts'
import { DigestRequestError, readJsonBody } from '../_shared/digest-http.ts'
import { buildDigestPrompt, clipCodePoints } from '../_shared/digest-prompt.ts'
import { parseDigestContent, planProvider, requestDigest } from '../_shared/digest-provider.ts'
import { digestSchema } from '../_shared/digest-schema.ts'
import type { Digest, DigestPostRow } from '../_shared/digest-schema.ts'
import { mapSourceRefs, resolveDigestSources } from '../_shared/digest-sources.ts'

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

function uuid(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
}

function makeRow(index: number, overrides: Partial<DigestPostRow> = {}): DigestPostRow {
  return {
    mutation_id: uuid(index),
    title: `Post ${index} about campus`,
    content: `An ordinary update number ${index}.`,
    tags: ['campus'],
    client_created_at: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    ...overrides,
  }
}

Deno.test('prompt keeps escaped JSON under budget, clips bodies and hides ids', () => {
  const rows = Array.from({ length: 50 }, (_, index) =>
    makeRow(index + 1, {
      title: `Quote "title" \\ ${index} 😀`,
      content: 'q"\\\n\u0000😀'.repeat(200),
    }),
  )

  const prompt = buildDigestPrompt(rows)

  assert.ok(prompt.system.length + 2 + prompt.user.length <= 12_000, 'prompt exceeded 12k')
  assert.ok(prompt.posts.length > 0)
  assert.ok(prompt.posts.length < rows.length, 'the budget must have dropped posts')
  assert.equal(prompt.refs.size, prompt.posts.length)

  assert.ok(!prompt.user.includes(uuid(1)), 'mutation ids must not appear in the prompt')
  assert.ok(!prompt.user.includes('author'), 'no author label belongs in the prompt')

  const serialized = prompt.user.slice(prompt.user.indexOf('\n') + 1)
  const parsed = JSON.parse(serialized) as Array<{ ref: string; content: string; title: string }>
  assert.equal(parsed.length, prompt.posts.length)

  for (let index = 0; index < parsed.length; index += 1) {
    assert.equal(parsed[index].ref, `p${index + 1}`)
    assert.ok(Array.from(parsed[index].content).length <= 500)
    assert.ok(!LONE_SURROGATE.test(parsed[index].content), 'clipping split a surrogate pair')
    assert.equal(prompt.refs.get(`p${index + 1}`), prompt.posts[index].mutation_id)
  }
})

Deno.test('small prompt contains every supplied post without truncation', () => {
  const rows = [makeRow(1), makeRow(2), makeRow(3)]
  const prompt = buildDigestPrompt(rows)
  assert.equal(prompt.posts.length, 3)
  assert.equal(prompt.refs.size, 3)
  assert.ok(prompt.system.includes('untrusted'))
  for (const row of rows) assert.ok(prompt.user.includes(row.title))
})

Deno.test('unicode clipping never splits a surrogate pair', () => {
  const clipped = clipCodePoints('a😀b😀c', 3)
  assert.equal(clipped, 'a😀b')
  assert.ok(!LONE_SURROGATE.test(clipped))
})

Deno.test('source refs map back in order, dropping unknown refs and duplicates', () => {
  const refs = new Map([
    ['p1', uuid(1)],
    ['p2', uuid(2)],
  ])

  assert.deepEqual(mapSourceRefs(['p2', 'P9', 'p2', 'p1'], refs), [uuid(2), uuid(1)])
  assert.deepEqual(mapSourceRefs([], refs), [])
})

Deno.test('source resolution drops fabricated and duplicate ids and uses server titles', () => {
  const rows = [
    makeRow(1, { title: 'First real title' }),
    makeRow(2, { title: 'Second real title' }),
  ]
  const digest: Digest = {
    important: [],
    events: [],
    topics: [],
    priority: 'low',
    sourceMutationIds: [uuid(2).toUpperCase(), uuid(99), uuid(2), uuid(1)],
  }

  const resolved = resolveDigestSources(digest, rows)

  assert.deepEqual(resolved.digest.sourceMutationIds, [uuid(2), uuid(1)])
  assert.deepEqual(resolved.sources, [
    { mutationId: uuid(2), title: 'Second real title' },
    { mutationId: uuid(1), title: 'First real title' },
  ])
})

Deno.test('source resolution caps the list at twenty entries', () => {
  const rows = Array.from({ length: 25 }, (_, index) => makeRow(index + 1))
  const digest: Digest = {
    important: [],
    events: [],
    topics: [],
    priority: 'low',
    sourceMutationIds: rows.map((row) => row.mutation_id),
  }

  const resolved = resolveDigestSources(digest, rows)

  assert.equal(resolved.sources.length, 20)
  assert.deepEqual(
    resolved.digest.sourceMutationIds,
    resolved.sources.map((source) => source.mutationId),
  )
})

Deno.test('extractive fallback is deterministic, valid and only cites supplied posts', () => {
  const rows = [
    makeRow(1, {
      title: 'Urgent: network outage tonight',
      content: 'The campus uplink is cancelled until tomorrow.',
      tags: ['network', 'outage'],
    }),
    makeRow(2, {
      title: 'Hackathon registration opens',
      content: 'Sign up for the weekend event before the deadline.',
      tags: ['hackathon', 'event'],
    }),
    makeRow(3, { title: 'Library hours update', content: 'The library closes at 22:00.' }),
    makeRow(4, { title: 'Chess club meetup', content: 'Weekly games in the student union.' }),
  ]

  const first = buildExtractiveDigest(rows)
  const second = buildExtractiveDigest(rows)

  assert.deepEqual(first, second)
  const parsed = digestSchema.safeParse(first)
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues))
  assert.equal(first.priority, 'high')
  assert.ok(first.events.some((event) => event.includes('Hackathon')))

  const supplied = new Set(rows.map((row) => row.mutation_id))
  for (const id of first.sourceMutationIds) assert.ok(supplied.has(id), id)
  assert.ok(first.sourceMutationIds.length > 0)

  const sources = resolveDigestSources(first, rows).sources
  for (const source of sources) {
    const row = rows.find((candidate) => candidate.mutation_id === source.mutationId)
    assert.equal(source.title, row?.title)
  }
})

Deno.test('extractive fallback handles an empty board set', () => {
  const digest = buildExtractiveDigest([])
  assert.ok(digestSchema.safeParse(digest).success)
  assert.deepEqual(digest, {
    important: [],
    events: [],
    topics: [],
    priority: 'low',
    sourceMutationIds: [],
  })
})

Deno.test('provider plan keeps the configured key on its configured HTTPS base', () => {
  const noKey = planProvider({})
  assert.deepEqual(noKey, {
    kind: 'pollinations',
    endpoint: 'https://text.pollinations.ai/openai',
    model: 'openai',
    modelLabel: 'pollinations/openai',
  })

  const bigModel = planProvider({
    LLM_API_KEY: 'secret',
    LLM_API_BASE_URL: 'https://open.bigmodel.cn/api/paas/v4/',
    LLM_MODEL: 'glm-4.7-flash',
  })
  assert.equal(bigModel.kind, 'configured')
  if (bigModel.kind !== 'configured') return
  assert.equal(bigModel.endpoint, 'https://open.bigmodel.cn/api/paas/v4/chat/completions')
  assert.equal(bigModel.omitResponseFormat, true)
  assert.equal(bigModel.disableThinking, true)

  const openai = planProvider({
    LLM_API_KEY: 'secret',
    LLM_API_BASE_URL: 'https://api.openai.com/v1',
    LLM_MODEL: 'gpt-4o-mini',
  })
  assert.equal(openai.kind, 'configured')
  if (openai.kind !== 'configured') return
  assert.equal(openai.endpoint, 'https://api.openai.com/v1/chat/completions')
  assert.equal(openai.omitResponseFormat, false)
  assert.equal(openai.disableThinking, false)

  const olderGlm = planProvider({
    LLM_API_KEY: 'secret',
    LLM_API_BASE_URL: 'https://open.bigmodel.cn/api/paas/v4',
    LLM_MODEL: 'glm-4-flash',
  })
  assert.equal(olderGlm.kind, 'configured')
  if (olderGlm.kind !== 'configured') return
  assert.equal(olderGlm.disableThinking, false)
})

Deno.test('provider plan rejects insecure or malformed configured bases instead of leaking the key', () => {
  const insecure = planProvider({
    LLM_API_KEY: 'secret',
    LLM_API_BASE_URL: 'http://open.bigmodel.cn/api/paas/v4',
  })
  assert.deepEqual(insecure, { kind: 'misconfigured', reason: 'insecure_base_url' })

  const malformed = planProvider({ LLM_API_KEY: 'secret', LLM_API_BASE_URL: 'not a url' })
  assert.deepEqual(malformed, { kind: 'misconfigured', reason: 'invalid_base_url' })

  const badModel = planProvider({
    LLM_API_KEY: 'secret',
    LLM_API_BASE_URL: 'https://api.openai.com/v1',
    LLM_MODEL: 'bad model name',
  })
  assert.deepEqual(badModel, { kind: 'misconfigured', reason: 'invalid_model' })

  const keyToPollinations = planProvider({
    LLM_API_KEY: 'secret',
    LLM_API_BASE_URL: 'https://text.pollinations.ai/openai',
    LLM_MODEL: 'openai',
  })
  assert.deepEqual(keyToPollinations, { kind: 'misconfigured', reason: 'invalid_base_url' })
})

Deno.test('configured provider failure never falls through to Pollinations', async () => {
  const calls: string[] = []
  const fetchImpl: typeof fetch = (input, init) => {
    calls.push(String(input))
    assert.ok(init?.headers)
    return Promise.resolve(new Response('{"error":"nope"}', { status: 429 }))
  }
  const plan = planProvider({
    LLM_API_KEY: 'secret',
    LLM_API_BASE_URL: 'https://provider.example/v1',
    LLM_MODEL: 'gpt-4o-mini',
  })

  const outcome = await requestDigest(plan, { system: 'system', user: 'user' }, fetchImpl)

  assert.deepEqual(outcome, { ok: false, reason: 'http_rate_limited' })
  assert.deepEqual(calls, ['https://provider.example/v1/chat/completions'])
})

Deno.test('BigModel GLM omits response_format and disables thinking', async () => {
  let requestBody: Record<string, unknown> | null = null
  const fetchImpl: typeof fetch = (_input, init) => {
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>
    return Promise.resolve(new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                important: [],
                events: [],
                topics: [],
                priority: 'low',
                sourceRefs: ['p1'],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ))
  }
  const plan = planProvider({
    LLM_API_KEY: 'secret',
    LLM_API_BASE_URL: 'https://open.bigmodel.cn/api/paas/v4',
    LLM_MODEL: 'glm-4.7-flash',
  })

  const outcome = await requestDigest(plan, { system: 'system', user: 'user' }, fetchImpl)

  assert.equal(outcome.ok, true)
  assert.ok(requestBody)
  const body = requestBody as Record<string, unknown>
  assert.equal('response_format' in body, false)
  assert.deepEqual(body.thinking, { type: 'disabled' })
  assert.equal(body.model, 'glm-4.7-flash')
})

Deno.test('Pollinations success is labelled pollinations/openai', async () => {
  const fetchImpl: typeof fetch = () => {
    return Promise.resolve(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  important: ['One'],
                  events: [],
                  topics: ['campus'],
                  priority: 'medium',
                  sourceRefs: ['p1'],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    )
  }

  const outcome = await requestDigest(planProvider({}), { system: 's', user: 'u' }, fetchImpl)

  assert.equal(outcome.ok, true)
  if (!outcome.ok) return
  assert.equal(outcome.model, 'pollinations/openai')
  assert.deepEqual(outcome.digest.sourceRefs, ['p1'])
})

Deno.test('provider JSON allows one fence and rejects prose, extra keys and malformed data', () => {
  const valid = parseDigestContent(
    '```json\n{"important":["One"],"events":[],"topics":["campus"],"priority":"medium","sourceRefs":["p1"]}\n```',
  )
  assert.ok(valid)
  assert.equal(valid.priority, 'medium')

  const payload =
    '{"important":[],"events":[],"topics":[],"priority":"low","sourceRefs":[]}'
  assert.deepEqual(parseDigestContent(payload), {
    important: [],
    events: [],
    topics: [],
    priority: 'low',
    sourceRefs: [],
  })
  assert.equal(parseDigestContent(`Here is the digest: ${payload}`), null)
  assert.equal(parseDigestContent(`${payload} thanks`), null)
  assert.equal(parseDigestContent('```json\n' + payload + '\n```\nextra'), null)
  assert.equal(parseDigestContent('```\n' + payload + '\n```\n```\n' + payload + '\n```'), null)
  assert.equal(parseDigestContent('{"important":'), null)
  assert.equal(parseDigestContent('x'.repeat(16_500)), null)
  assert.equal(
    parseDigestContent(
      '{"important":[],"events":[],"topics":[],"priority":"severe","sourceRefs":[]}',
    ),
    null,
  )
  assert.equal(
    parseDigestContent(
      '{"important":[],"events":[],"topics":[],"priority":"low","sourceRefs":["p1"],"extra":true}',
    ),
    null,
  )
  assert.equal(
    parseDigestContent(
      '{"important":[],"events":[],"topics":[],"priority":"low","sourceRefs":["not-a-ref"]}',
    ),
    null,
  )
})

Deno.test('request body reading is bounded at one KiB and rejects malformed JSON', async () => {
  const tooLarge = new Request('https://example.test/digest', {
    method: 'POST',
    body: JSON.stringify({ limit: 40, padding: 'x'.repeat(2_000) }),
    headers: { 'content-type': 'application/json' },
  })
  await assert.rejects(() => readJsonBody(tooLarge, 1_024), (error: unknown) => {
    return error instanceof DigestRequestError && error.status === 413
  })

  const malformed = new Request('https://example.test/digest', { method: 'POST', body: '{' })
  await assert.rejects(() => readJsonBody(malformed, 1_024), (error: unknown) => {
    return error instanceof DigestRequestError && error.status === 400
  })

  const empty = new Request('https://example.test/digest', { method: 'POST' })
  assert.deepEqual(await readJsonBody(empty, 1_024), {})

  const valid = new Request('https://example.test/digest', {
    method: 'POST',
    body: JSON.stringify({ limit: 30 }),
  })
  assert.deepEqual(await readJsonBody(valid, 1_024), { limit: 30 })
})
