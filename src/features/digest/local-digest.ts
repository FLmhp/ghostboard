import type { Post } from '../../types/post'
import {
  DIGEST_LIMITS,
  digestUuidSchema,
  type Digest,
  type DigestSource,
  type DigestSuccess,
} from './digest-schema'

/** The client asks Dexie for this many recent rows and summarizes them locally. */
export const LOCAL_DIGEST_POST_LIMIT = 40

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g
const TOKEN = /[\p{L}\p{N}]+/gu
const NUMERIC = /^\p{N}+$/u
const WHITESPACE = /\s+/gu

const URGENT_KEYWORDS: Readonly<Record<string, true>> = {
  urgent: true,
  urgently: true,
  asap: true,
  immediately: true,
  deadline: true,
  due: true,
  cancel: true,
  canceled: true,
  cancelled: true,
  closure: true,
  closed: true,
  closing: true,
  outage: true,
  emergency: true,
  alert: true,
  warning: true,
  mandatory: true,
  required: true,
  maintenance: true,
  suspend: true,
  suspended: true,
  reminder: true,
  important: true,
}

const ANNOUNCEMENT_KEYWORDS: Readonly<Record<string, true>> = {
  announcement: true,
  announce: true,
  announced: true,
  notice: true,
  update: true,
  updated: true,
  rule: true,
  rules: true,
  policy: true,
  reminder: true,
  important: true,
}

const EVENT_KEYWORDS: Readonly<Record<string, true>> = {
  event: true,
  events: true,
  meetup: true,
  meet: true,
  workshop: true,
  seminar: true,
  lecture: true,
  concert: true,
  festival: true,
  hackathon: true,
  showcase: true,
  screening: true,
  performance: true,
  party: true,
  rsvp: true,
  schedule: true,
  scheduled: true,
  calendar: true,
  tomorrow: true,
  tonight: true,
  weekend: true,
  tour: true,
  mic: true,
  starts: true,
  begins: true,
  night: true,
  monday: true,
  tuesday: true,
  wednesday: true,
  thursday: true,
  friday: true,
  saturday: true,
  sunday: true,
}

const STOPWORDS: Readonly<Record<string, true>> = {
  the: true,
  and: true,
  for: true,
  with: true,
  that: true,
  this: true,
  from: true,
  have: true,
  will: true,
  your: true,
  you: true,
  are: true,
  was: true,
  were: true,
  not: true,
  but: true,
  they: true,
  there: true,
  their: true,
  what: true,
  when: true,
  where: true,
  who: true,
  how: true,
  why: true,
  all: true,
  any: true,
  can: true,
  could: true,
  would: true,
  should: true,
  about: true,
  into: true,
  over: true,
  under: true,
  after: true,
  before: true,
  more: true,
  most: true,
  some: true,
  such: true,
  than: true,
  then: true,
  them: true,
  these: true,
  those: true,
  just: true,
  only: true,
  also: true,
  very: true,
  too: true,
  out: true,
  off: true,
  its: true,
  our: true,
  ours: true,
  has: true,
  had: true,
  been: true,
  being: true,
  new: true,
  old: true,
  one: true,
  two: true,
  get: true,
  got: true,
  like: true,
  make: true,
  made: true,
  see: true,
  saw: true,
  now: true,
  day: true,
  time: true,
  today: true,
  still: true,
  back: true,
  next: true,
  last: true,
  here: true,
  post: true,
  posts: true,
  thread: true,
  threads: true,
  board: true,
  boards: true,
  ghostboard: true,
  anyone: true,
  anybody: true,
  everyone: true,
  something: true,
  someone: true,
  thing: true,
  things: true,
  really: true,
  maybe: true,
  much: true,
  many: true,
}

/**
 * Flattens whitespace, drops unpaired surrogates, and clips by whole code
 * points so a bound never splits a surrogate pair. The UTF-16 length is kept
 * within `maxLength`, which is at least as strict as the schema's limit.
 */
export function sanitizeDigestText(value: string, maxLength: number): string {
  const wellFormed = value.replace(LONE_SURROGATE, '\uFFFD').replace(WHITESPACE, ' ').trim()
  if (wellFormed === '') {
    return ''
  }

  let clipped = ''
  let units = 0
  for (const character of wellFormed) {
    const next = units + character.length
    if (next > maxLength) {
      break
    }
    clipped += character
    units = next
  }
  return clipped.trim()
}

function newestFirst(posts: readonly Post[]): Post[] {
  return [...posts]
    .sort((left, right) => {
      if (left.clientCreatedAt !== right.clientCreatedAt) {
        return left.clientCreatedAt < right.clientCreatedAt ? 1 : -1
      }
      return left.mutationId < right.mutationId ? -1 : left.mutationId > right.mutationId ? 1 : 0
    })
    .slice(0, LOCAL_DIGEST_POST_LIMIT)
}

function tokenize(value: string): string[] {
  return Array.from(value.matchAll(TOKEN), (match) => match[0])
}

function keywordsOf(post: Post): Set<string> {
  const text = `${post.title} ${post.content} ${post.tags.join(' ')}`
  return new Set(tokenize(text).map((token) => token.toLowerCase()))
}

function matchesAny(
  tokens: ReadonlySet<string>,
  keywords: Readonly<Record<string, true>>,
): boolean {
  for (const token of tokens) {
    if (Object.hasOwn(keywords, token)) {
      return true
    }
  }
  return false
}

function pushUniqueTitle(
  titles: string[],
  seen: Set<string>,
  post: Post,
  limit: number,
): void {
  if (titles.length >= limit) {
    return
  }
  const title = sanitizeDigestText(post.title, DIGEST_LIMITS.itemLength)
  const key = title.toLowerCase()
  if (title === '' || seen.has(key)) {
    return
  }
  seen.add(key)
  titles.push(title)
}

function collectTopics(posts: readonly Post[]): string[] {
  const topics: string[] = []
  const seen = new Set<string>()
  const add = (value: string): void => {
    if (topics.length >= DIGEST_LIMITS.topics) {
      return
    }
    const topic = sanitizeDigestText(value, DIGEST_LIMITS.topicLength)
    const key = topic.toLowerCase()
    if (topic === '' || seen.has(key)) {
      return
    }
    seen.add(key)
    topics.push(topic)
  }

  for (const post of posts) {
    for (const tag of post.tags) {
      add(tag)
    }
    if (topics.length >= DIGEST_LIMITS.topics) {
      return topics
    }
  }

  const counts = new Map<string, { count: number; display: string }>()
  for (const post of posts) {
    for (const token of tokenize(`${post.title} ${post.content}`)) {
      const key = token.toLowerCase()
      if (Array.from(key).length < 3 || NUMERIC.test(key) || Object.hasOwn(STOPWORDS, key)) {
        continue
      }
      const entry = counts.get(key)
      if (entry === undefined) {
        counts.set(key, { count: 1, display: token })
      } else {
        entry.count += 1
      }
    }
  }

  const ranked = [...counts.entries()]
    .filter(([, entry]) => entry.count >= 2)
    .sort((left, right) => (
      right[1].count - left[1].count
      || (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0)
    ))

  for (const [, entry] of ranked) {
    add(entry.display)
    if (topics.length >= DIGEST_LIMITS.topics) {
      break
    }
  }

  return topics
}

/**
 * Every source is an actual input post, newest first, with a title derived
 * from the post itself. IDs are unique and validated so the envelope can
 * never cite a post that was not supplied.
 */
function collectSources(posts: readonly Post[]): DigestSource[] {
  const sources: DigestSource[] = []
  const seen = new Set<string>()
  for (const post of posts) {
    if (sources.length >= DIGEST_LIMITS.sources) {
      break
    }
    const { mutationId } = post
    if (seen.has(mutationId) || !digestUuidSchema.safeParse(mutationId).success) {
      continue
    }
    const title = sanitizeDigestText(post.title, DIGEST_LIMITS.itemLength)
    if (title === '') {
      continue
    }
    seen.add(mutationId)
    sources.push({ mutationId, title })
  }
  return sources
}

/**
 * Deterministic extractive digest over the supplied rows. It never invents a
 * source, item, topic or timestamp: every string is derived from post text.
 */
export function buildLocalDigest(
  posts: readonly Post[],
  generatedAt: string = new Date().toISOString(),
): DigestSuccess {
  const recent = newestFirst(posts)
  const important: string[] = []
  const events: string[] = []
  const importantSeen = new Set<string>()
  const eventSeen = new Set<string>()

  let urgentCount = 0
  let announcementCount = 0
  let eventCount = 0
  for (const post of recent) {
    const tokens = keywordsOf(post)
    const urgent = matchesAny(tokens, URGENT_KEYWORDS)
    const announced = matchesAny(tokens, ANNOUNCEMENT_KEYWORDS)
    const event = matchesAny(tokens, EVENT_KEYWORDS)

    if (urgent) {
      urgentCount += 1
    }
    if (announced) {
      announcementCount += 1
    }
    if (event) {
      eventCount += 1
    }
    if (urgent || announced) {
      pushUniqueTitle(important, importantSeen, post, DIGEST_LIMITS.important)
    }
    if (event) {
      pushUniqueTitle(events, eventSeen, post, DIGEST_LIMITS.events)
    }
  }

  const topics = collectTopics(recent)
  const sources = collectSources(recent)

  const priority: Digest['priority'] = urgentCount > 0
    ? 'high'
    : eventCount > 0 || announcementCount > 0
      ? 'medium'
      : 'low'

  const digest: Digest = {
    important,
    events,
    topics,
    priority,
    sourceMutationIds: sources.map((source) => source.mutationId),
  }

  return {
    ok: true,
    digest,
    generatedAt,
    mode: 'local-fallback',
    sources,
  }
}
