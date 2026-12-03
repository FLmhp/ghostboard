import type { Board } from '../../types/board'
import type { Post } from '../../types/post'

/**
 * Fixed seed data shared by the shell's Mock_Repository and, later, by the
 * Dexie seed and the Supabase seed migration. Board ids and slugs are stable.
 */
export const seedBoards: Board[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    slug: 'announcements',
    name: 'Announcements',
    description: 'Official community announcements.',
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    slug: 'campus',
    name: 'Campus',
    description: 'Campus news and facilities.',
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    slug: 'events',
    name: 'Events',
    description: 'Upcoming events and meetups.',
  },
  {
    id: '00000000-0000-4000-8000-000000000004',
    slug: 'general',
    name: 'General',
    description: 'General discussion.',
  },
  {
    id: '00000000-0000-4000-8000-000000000005',
    slug: 'help',
    name: 'Help',
    description: 'Ask for help.',
  },
]

const ANNOUNCEMENTS = seedBoards[0]!.id
const CAMPUS = seedBoards[1]!.id
const EVENTS = seedBoards[2]!.id
const GENERAL = seedBoards[3]!.id

function seedPost(
  index: number,
  boardId: string,
  authorLabel: string,
  title: string,
  content: string,
  tags: string[],
  clientCreatedAt: string,
): Post {
  return {
    mutationId: `00000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`,
    boardId,
    authorLabel,
    title,
    content,
    tags,
    clientCreatedAt,
    syncStatus: null,
    origin: 'mock-seed',
  }
}

export const seedPosts: Post[] = [
  seedPost(
    1,
    ANNOUNCEMENTS,
    'SYSOP',
    'GhostBoard is back online',
    'The old bulletin board has been resurrected. Same green phosphor, new wires.\nBe kind, post often.',
    ['announcement'],
    '2026-11-30T08:00:00.000Z',
  ),
  seedPost(
    2,
    ANNOUNCEMENTS,
    'MOD',
    'House rules for the new term',
    'Keep posts on topic, credit sources, and never post anyone else’s personal details.',
    ['policy'],
    '2026-11-29T17:45:00.000Z',
  ),
  seedPost(
    3,
    ANNOUNCEMENTS,
    'ARCHIVIST',
    'Server room tour this Friday',
    'Meet at the east stairwell at 16:00. The tour is capped at twelve people.',
    [],
    '2026-11-28T12:30:00.000Z',
  ),
  seedPost(
    4,
    CAMPUS,
    'GUEST',
    'Library extends weekend hours',
    'The main library now closes at 22:00 on Saturdays and Sundays through exams.',
    ['library'],
    '2026-12-02T10:15:00.000Z',
  ),
  seedPost(
    5,
    CAMPUS,
    'GUEST',
    'New bike racks near the east gate',
    'Forty covered spaces went in over the break. The old racks are being removed.',
    ['facilities'],
    '2026-12-01T09:05:00.000Z',
  ),
  seedPost(
    6,
    CAMPUS,
    'GUEST',
    'Cafeteria menu rotation',
    'The noodle bar returns on Tuesdays. Post your requests for the next rotation.',
    [],
    '2026-11-27T18:20:00.000Z',
  ),
  seedPost(
    7,
    CAMPUS,
    'MOD',
    'Quiet study room booking',
    'Bookings open 48 hours ahead. The third-floor rooms have the good chairs.',
    ['study'],
    '2026-11-26T11:40:00.000Z',
  ),
  seedPost(
    8,
    EVENTS,
    'GUEST',
    'Retro computing club meetup',
    'Bring a machine that boots. We have a working CRT and too many floppy disks.',
    ['clubs'],
    '2026-12-03T19:00:00.000Z',
  ),
  seedPost(
    9,
    EVENTS,
    'GUEST',
    'Lantern night on the quad',
    'Paper lanterns, hot cider, and a very questionable playlist. Starts at dusk.',
    ['social'],
    '2026-12-02T20:30:00.000Z',
  ),
  seedPost(
    10,
    EVENTS,
    'GUEST',
    'Open mic at the student union',
    'Sign-up sheet goes up at 18:00. Five minutes per act, no exceptions.',
    [],
    '2026-11-30T15:10:00.000Z',
  ),
  seedPost(
    11,
    EVENTS,
    'ARCHIVIST',
    'Hack night: build a BBS',
    'One evening, one terminal, one very old protocol. Beginners welcome.',
    ['clubs', 'tech'],
    '2026-11-29T09:25:00.000Z',
  ),
  seedPost(
    12,
    GENERAL,
    'GUEST',
    'What is your favourite terminal font?',
    'I keep coming back to a monospace with a slashed zero. Convince me otherwise.',
    ['offtopic'],
    '2026-12-03T21:40:00.000Z',
  ),
  seedPost(
    13,
    GENERAL,
    'GUEST',
    'Best coffee near campus?',
    'The place on the corner is fine, but the queue at 09:00 is unreal.',
    [],
    '2026-12-02T07:55:00.000Z',
  ),
  seedPost(
    14,
    GENERAL,
    'GUEST',
    'Anyone else miss the old bulletin boards?',
    'There was something honest about a text-only board and a 2400 baud modem.',
    ['nostalgia'],
    '2026-12-01T13:35:00.000Z',
  ),
  seedPost(
    15,
    GENERAL,
    'GUEST',
    'Study playlist thread',
    'Post one album that gets you through a problem set. No lyrics, ideally.',
    ['music'],
    '2026-11-28T22:05:00.000Z',
  ),
  seedPost(
    16,
    GENERAL,
    'GUEST',
    'Introduce yourself',
    'New here? Say hello, name a favourite book, and mention your favourite board.',
    [],
    '2026-11-25T16:00:00.000Z',
  ),
]
