import { validatePostInput } from '../../lib/post-validator'
import type { Board } from '../../types/board'
import type { Post } from '../../types/post'
import { filterPostsByBoard } from './filter-posts'
import type {
  CreatePostInput,
  PostRepository,
  RepositoryError,
  RepositoryErrorKind,
  RepositoryResult,
} from './post-repository'

export interface MockRepositoryTestHooks {
  failNextCall: (
    operation: 'listBoards' | 'listPostsByBoard' | 'createPost',
    kind: RepositoryErrorKind,
  ) => void
  delayNextCall: (
    operation: 'listBoards' | 'listPostsByBoard' | 'createPost',
    ms: number,
  ) => void
}

export type MockRepository = PostRepository & MockRepositoryTestHooks

type Operation = 'listBoards' | 'listPostsByBoard' | 'createPost'

function clonePost(post: Post): Post {
  return { ...post, tags: [...post.tags] }
}

function failure(kind: RepositoryErrorKind, message: string): RepositoryError {
  if (kind === 'validation') {
    return { kind, message, fieldErrors: { title: message } }
  }
  return { kind, message }
}

export function createMockRepository(
  seedBoards: Board[],
  seedPosts: Post[],
): MockRepository {
  const boards = seedBoards.map((board) => ({ ...board }))
  const posts = seedPosts.map(clonePost)
  const failures = new Map<Operation, RepositoryErrorKind[]>()
  const delays = new Map<Operation, number[]>()

  function queueFailure(operation: Operation, kind: RepositoryErrorKind): void {
    const queue = failures.get(operation) ?? []
    queue.push(kind)
    failures.set(operation, queue)
  }

  function queueDelay(operation: Operation, ms: number): void {
    const queue = delays.get(operation) ?? []
    queue.push(ms)
    delays.set(operation, queue)
  }

  async function prepare(operation: Operation): Promise<RepositoryError | null> {
    const delay = delays.get(operation)?.shift()
    const kind = failures.get(operation)?.shift()
    if (delay !== undefined && delay > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, delay))
    }
    return kind === undefined ? null : failure(kind, `Injected ${kind} failure for ${operation}.`)
  }

  return {
    async listBoards(): Promise<RepositoryResult<Board[]>> {
      const injected = await prepare('listBoards')
      if (injected !== null) {
        return { ok: false, error: injected }
      }
      return { ok: true, value: boards.map((board) => ({ ...board })) }
    },

    async listPostsByBoard(boardId: string): Promise<RepositoryResult<Post[]>> {
      const injected = await prepare('listPostsByBoard')
      if (injected !== null) {
        return { ok: false, error: injected }
      }
      if (!boards.some((board) => board.id === boardId)) {
        return {
          ok: false,
          error: { kind: 'not-found', message: `Board ${boardId} does not exist.` },
        }
      }
      return { ok: true, value: filterPostsByBoard(posts, boardId).map(clonePost) }
    },

    async createPost(input: CreatePostInput): Promise<RepositoryResult<Post>> {
      const injected = await prepare('createPost')
      if (injected !== null) {
        return { ok: false, error: injected }
      }
      if (!boards.some((board) => board.id === input.boardId)) {
        return {
          ok: false,
          error: { kind: 'not-found', message: `Board ${input.boardId} does not exist.` },
        }
      }

      const validation = validatePostInput({ title: input.title, content: input.content })
      if (!validation.valid) {
        return {
          ok: false,
          error: {
            kind: 'validation',
            message: 'Post input is invalid.',
            fieldErrors: validation.errors,
          },
        }
      }

      const post: Post = {
        mutationId: crypto.randomUUID(),
        boardId: input.boardId,
        authorLabel: 'GUEST',
        title: validation.value.title,
        content: validation.value.content,
        tags: [],
        clientCreatedAt: new Date().toISOString(),
        syncStatus: null,
        origin: 'local-demo',
      }
      posts.push(post)
      return { ok: true, value: clonePost(post) }
    },

    failNextCall(operation, kind) {
      queueFailure(operation, kind)
    },

    delayNextCall(operation, ms) {
      queueDelay(operation, ms)
    },
  }
}
