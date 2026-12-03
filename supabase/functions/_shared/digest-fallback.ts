import { DIGEST_MAX_SOURCES } from './digest-schema.ts'
import { clipCodePoints } from './digest-prompt.ts'
import type { Digest, DigestPostRow } from './digest-schema.ts'

const URGENT_PATTERN = /\b(?:urgent|emergency|outage|cancelled|canceled|cancel)\b/i
const DEADLINE_PATTERN = /\b(?:deadline|important|reminder|closing|closed|notice)\b/i
const EVENT_PATTERN =
  /\b(?:events?|meetups?|workshops?|concerts?|festivals?|fest|hackathons?|part(?:y|ies)|screenings?|lectures?|seminars?|registration)\b/i

const TOPIC_STOPWORDS: Record<string, true> = {
  the: true,
  and: true,
  for: true,
  with: true,
  from: true,
  this: true,
  that: true,
  these: true,
  those: true,
  are: true,
  was: true,
  were: true,
  have: true,
  has: true,
  had: true,
  will: true,
  would: true,
  can: true,
  could: true,
  should: true,
  about: true,
  into: true,
  over: true,
  under: true,
  after: true,
  before: true,
  today: true,
  tomorrow: true,
  tonight: true,
  please: true,
  thanks: true,
  thank: true,
  your: true,
  you: true,
  our: true,
  their: true,
  them: true,
  there: true,
  where: true,
  when: true,
  what: true,
  who: true,
  how: true,
  why: true,
  not: true,
  but: true,
  all: true,
  any: true,
  new: true,
  now: true,
  get: true,
  got: true,
  just: true,
  like: true,
  more: true,
  most: true,
  some: true,
  very: true,
}

function postText(row: DigestPostRow): string {
  return `${row.title}\n${row.content}`
}

function snippet(row: DigestPostRow): string {
  return clipCodePoints(row.title.trim(), 200)
}

function matchingTitles(
  rows: readonly DigestPostRow[],
  pattern: RegExp,
  max: number,
): string[] {
  const titles: string[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (titles.length >= max) break
    if (!pattern.test(postText(row))) continue
    const title = snippet(row)
    if (!title || seen.has(title)) continue
    seen.add(title)
    titles.push(title)
  }
  return titles
}

function derivePriority(rows: readonly DigestPostRow[]): Digest['priority'] {
  let urgent = false
  let deadline = false
  for (const row of rows) {
    const text = postText(row)
    if (URGENT_PATTERN.test(text)) urgent = true
    else if (DEADLINE_PATTERN.test(text)) deadline = true
  }
  if (urgent) return 'high'
  if (deadline) return 'medium'
  return 'low'
}

function deriveTopics(rows: readonly DigestPostRow[]): string[] {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const text = `${row.title} ${row.tags.join(' ')}`.toLowerCase()
    const tokens = text.match(/[\p{L}\p{N}]{3,}/gu) ?? []
    for (const token of tokens) {
      if (TOPIC_STOPWORDS[token] === true) continue
      counts.set(token, (counts.get(token) ?? 0) + 1)
    }
  }

  const ranked = [...counts.entries()].sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1]
    return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0
  })

  const topics: string[] = []
  for (const [token] of ranked) {
    const topic = clipCodePoints(token, 60)
    if (topic) topics.push(topic)
    if (topics.length >= 8) break
  }
  return topics
}

/**
 * Deterministic extractive digest used when no provider can return valid
 * output. Every string is taken from the supplied rows and every source id is
 * a real row id; nothing is fabricated.
 */
export function buildExtractiveDigest(rows: readonly DigestPostRow[]): Digest {
  const important = matchingTitles(rows, URGENT_PATTERN, 5)
  if (important.length === 0) {
    for (const row of rows.slice(0, 3)) {
      const title = snippet(row)
      if (title) important.push(title)
    }
  }

  const events = matchingTitles(rows, EVENT_PATTERN, 5)
  const topics = deriveTopics(rows)

  const sourceIds: string[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (sourceIds.length >= DIGEST_MAX_SOURCES) break
    if (!URGENT_PATTERN.test(postText(row)) && !EVENT_PATTERN.test(postText(row))) continue
    if (seen.has(row.mutation_id)) continue
    seen.add(row.mutation_id)
    sourceIds.push(row.mutation_id)
  }
  if (sourceIds.length === 0) {
    for (const row of rows.slice(0, 3)) {
      if (sourceIds.length >= DIGEST_MAX_SOURCES) break
      if (seen.has(row.mutation_id)) continue
      seen.add(row.mutation_id)
      sourceIds.push(row.mutation_id)
    }
  }

  return {
    important,
    events,
    topics,
    priority: derivePriority(rows),
    sourceMutationIds: sourceIds,
  }
}
