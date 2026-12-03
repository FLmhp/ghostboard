import { describe, expect, expectTypeOf, it, vi } from 'vitest'

import {
  createMockRepository,
  type MockRepository,
  type MockRepositoryTestHooks,
} from '../../src/db/repositories/mock-repository'
import type { PostRepository, RepositoryErrorKind } from '../../src/db/repositories/post-repository'
import { seedBoards, seedPosts } from '../../src/db/repositories/seed-data'
import { FIXED_NOW, installFixedClock } from './helpers/fixed-clock'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

type Operation = 'listBoards' | 'listPostsByBoard' | 'createPost'

const OPERATIONS: readonly Operation[] = ['listBoards', 'listPostsByBoard', 'createPost']
const ERROR_KINDS: readonly RepositoryErrorKind[] = ['validation', 'not-found', 'unavailable']

function freshRepository(): MockRepository {
  return createMockRepository(seedBoards, seedPosts)
}

function callOperation(repository: MockRepository, operation: Operation) {
  switch (operation) {
    case 'listBoards':
      return repository.listBoards()
    case 'listPostsByBoard':
      return repository.listPostsByBoard(seedBoards[0]!.id)
    case 'createPost':
      return repository.createPost({
        boardId: seedBoards[0]!.id,
        title: 'Title',
        content: 'Content',
      })
  }
}

async function totalPosts(repository: PostRepository): Promise<number> {
  let total = 0
  for (const board of seedBoards) {
    const result = await repository.listPostsByBoard(board.id)
    if (result.ok) {
      total += result.value.length
    }
  }
  return total
}

describe('MockRepository', () => {
  it('lists the five seed boards in order', async () => {
    const result = await freshRepository().listBoards()
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.map((board) => board.slug)).toEqual([
        'announcements',
        'campus',
        'events',
        'general',
        'help',
      ])
    }
  })

  it('creates a post with the derived fields and returns it in the board list', async () => {
    const repository = freshRepository()
    const boardId = seedBoards[0]!.id
    const restoreClock = installFixedClock()

    const created = await repository.createPost({
      boardId,
      title: '  Fresh post  ',
      content: '  With trimmed body  ',
    }).finally(restoreClock)

    expect(created.ok).toBe(true)
    if (!created.ok) {
      return
    }

    expect(created.value.mutationId).toMatch(UUID_V4)
    expect(created.value.boardId).toBe(boardId)
    expect(created.value.title).toBe('Fresh post')
    expect(created.value.content).toBe('With trimmed body')
    expect(created.value.authorLabel).toBe('GUEST')
    expect(created.value.tags).toEqual([])
    expect(created.value.origin).toBe('local-demo')
    expect(created.value.syncStatus).toBeNull()
    expect(created.value.clientCreatedAt).toBe(new Date(FIXED_NOW).toISOString())

    const listed = await repository.listPostsByBoard(boardId)
    expect(listed.ok).toBe(true)
    if (listed.ok) {
      expect(
        listed.value.filter((post) => post.mutationId === created.value.mutationId),
      ).toHaveLength(1)
    }
  })

  it('returns not-found for an unknown board on create and list', async () => {
    const repository = freshRepository()
    const unknownBoardId = '00000000-0000-4000-8000-00000000ffff'

    const created = await repository.createPost({
      boardId: unknownBoardId,
      title: 'Title',
      content: 'Content',
    })
    expect(created.ok).toBe(false)
    if (!created.ok) {
      expect(created.error.kind).toBe('not-found')
    }

    const listed = await repository.listPostsByBoard(unknownBoardId)
    expect(listed.ok).toBe(false)
    if (!listed.ok) {
      expect(listed.error.kind).toBe('not-found')
    }
  })

  it('rejects invalid input as validation and stores nothing', async () => {
    const repository = freshRepository()
    const before = await totalPosts(repository)

    const result = await repository.createPost({
      boardId: seedBoards[0]!.id,
      title: '   ',
      content: 'Content',
    })

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('validation')
      expect(result.error.fieldErrors?.title).toBeDefined()
    }
    expect(await totalPosts(repository)).toBe(before)
  })

  describe('failNextCall', () => {
    for (const operation of OPERATIONS) {
      it(`applies an injected failure only to ${operation}`, async () => {
        const repository = freshRepository()
        repository.failNextCall(operation, 'unavailable')

        for (const calledOperation of OPERATIONS) {
          const result = await callOperation(repository, calledOperation)
          expect(result.ok).toBe(calledOperation !== operation)
          if (!result.ok) {
            expect(result.error.kind).toBe('unavailable')
          }
        }
      })

      for (const kind of ERROR_KINDS) {
        it(`fails ${operation} once with the injected ${kind} kind`, async () => {
          const repository = freshRepository()
          repository.failNextCall(operation, kind)

          const failed = await callOperation(repository, operation)
          expect(failed.ok).toBe(false)
          if (!failed.ok) {
            expect(failed.error.kind).toBe(kind)
            if (kind === 'validation') {
              expect(failed.error.fieldErrors).toBeDefined()
            } else {
              expect(failed.error.fieldErrors).toBeUndefined()
            }
          }

          const recovered = await callOperation(repository, operation)
          expect(recovered.ok).toBe(true)
        })
      }
    }
  })

  describe('delayNextCall', () => {
    for (const operation of OPERATIONS) {
      it(`delays only the next ${operation} call and still completes`, async () => {
        vi.useFakeTimers({ toFake: ['setTimeout'] })
        try {
          const repository = freshRepository()
          repository.delayNextCall(operation, 1_000)

          let settled = false
          const delayed = callOperation(repository, operation).then((result) => {
            settled = true
            return result
          })

          await Promise.resolve()
          expect(settled).toBe(false)

          await vi.advanceTimersByTimeAsync(1_000)
          const delayedResult = await delayed
          expect(delayedResult.ok).toBe(true)
          expect(vi.getTimerCount()).toBe(0)

          const immediate = await callOperation(repository, operation)
          expect(immediate.ok).toBe(true)
          expect(vi.getTimerCount()).toBe(0)
        } finally {
          vi.useRealTimers()
        }
      })
    }

    it('reserves the delay and failure for the first caller, not a faster later caller', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      try {
        const repository = freshRepository()
        repository.delayNextCall('listBoards', 1_000)
        repository.failNextCall('listBoards', 'unavailable')

        const slowFailure = repository.listBoards()
        const fastSuccess = repository.listBoards()

        const fastResult = await fastSuccess
        expect(fastResult.ok).toBe(true)

        await vi.advanceTimersByTimeAsync(1_000)
        const slowResult = await slowFailure
        expect(slowResult.ok).toBe(false)
        if (!slowResult.ok) {
          expect(slowResult.error.kind).toBe('unavailable')
        }

        const recovered = await repository.listBoards()
        expect(recovered.ok).toBe(true)
      } finally {
        vi.useRealTimers()
      }
    })
  })

  it('returns defensive copies from list and create', async () => {
    const repository = freshRepository()
    const boardId = seedBoards[3]!.id

    const firstList = await repository.listPostsByBoard(boardId)
    expect(firstList.ok).toBe(true)
    if (!firstList.ok) {
      return
    }
    const target = firstList.value[0]
    expect(target).toBeDefined()
    if (target === undefined) {
      return
    }
    target.title = 'mutated'
    target.tags.push('mutated')

    const secondList = await repository.listPostsByBoard(boardId)
    expect(secondList.ok).toBe(true)
    if (secondList.ok) {
      const same = secondList.value.find((post) => post.mutationId === target.mutationId)
      expect(same?.title).not.toBe('mutated')
      expect(same?.tags).not.toContain('mutated')
    }

    const created = await repository.createPost({ boardId, title: 'Title', content: 'Body' })
    expect(created.ok).toBe(true)
    if (created.ok) {
      created.value.tags.push('mutated')
      const listed = await repository.listPostsByBoard(boardId)
      if (listed.ok) {
        const stored = listed.value.find((post) => post.mutationId === created.value.mutationId)
        expect(stored?.tags).toEqual([])
      }
    }
  })

  it('keeps the mutationId stable across reads', async () => {
    const repository = freshRepository()
    const boardId = seedBoards[0]!.id
    const created = await repository.createPost({ boardId, title: 'Title', content: 'Body' })
    expect(created.ok).toBe(true)
    if (!created.ok) {
      return
    }

    const listed = await repository.listPostsByBoard(boardId)
    expect(listed.ok).toBe(true)
    if (listed.ok) {
      expect(listed.value.map((post) => post.mutationId)).toContain(created.value.mutationId)
    }
  })

  it('filters posts by board', async () => {
    const repository = freshRepository()
    for (const board of seedBoards) {
      const result = await repository.listPostsByBoard(board.id)
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.value.every((post) => post.boardId === board.id)).toBe(true)
      }
    }

    const help = await repository.listPostsByBoard(seedBoards[4]!.id)
    expect(help.ok).toBe(true)
    if (help.ok) {
      expect(help.value).toEqual([])
    }
  })

  it('keeps the test hooks out of the production PostRepository contract', () => {
    expectTypeOf<PostRepository>().not.toHaveProperty('failNextCall')
    expectTypeOf<PostRepository>().not.toHaveProperty('delayNextCall')
    expectTypeOf<MockRepositoryTestHooks>().toHaveProperty('failNextCall')
    expectTypeOf<MockRepositoryTestHooks>().toHaveProperty('delayNextCall')
    expectTypeOf<MockRepository>().toExtend<PostRepository>()
  })
})
