import { describe, expect, it } from 'vitest'

import { installTestHooks, type TestHooksTarget } from '../../src/app/test-hooks'
import { createMockRepository } from '../../src/db/repositories/mock-repository'
import { seedBoards, seedPosts } from '../../src/db/repositories/seed-data'

function makeRepository() {
  return createMockRepository(seedBoards, seedPosts)
}

function newTarget(): TestHooksTarget {
  return {}
}

describe('installTestHooks', () => {
  it('installs only the two hook members when the build flag and testHooks=1 are both set', () => {
    const repository = makeRepository()
    const target = newTarget()

    const cleanup = installTestHooks({
      target,
      repository,
      isTestBuild: true,
      search: '?testHooks=1',
    })

    const hooks = target.__ghostboardTestHooks
    expect(hooks).toBeDefined()
    expect(Object.keys(hooks!).sort()).toEqual(['delayNextCall', 'failNextCall'])
    expect(typeof hooks!.failNextCall).toBe('function')
    expect(typeof hooks!.delayNextCall).toBe('function')
    expect((hooks as unknown as Record<string, unknown>).listBoards).toBeUndefined()

    cleanup()
  })

  it('installs nothing in a Normal_Build even with testHooks=1', () => {
    const repository = makeRepository()
    const target = newTarget()

    const cleanup = installTestHooks({
      target,
      repository,
      isTestBuild: false,
      search: '?testHooks=1',
    })

    expect(target.__ghostboardTestHooks).toBeUndefined()
    expect(Object.keys(target)).toEqual([])
    expect(() => cleanup()).not.toThrow()
  })

  it.each(['', '?testHooks=0', '?other=1'])(
    'installs nothing when the search string is %j',
    (search) => {
      const repository = makeRepository()
      const target = newTarget()

      installTestHooks({ target, repository, isTestBuild: true, search })

      expect(target.__ghostboardTestHooks).toBeUndefined()
    },
  )

  it('removes the property when the cleanup runs', () => {
    const repository = makeRepository()
    const target = newTarget()

    const cleanup = installTestHooks({
      target,
      repository,
      isTestBuild: true,
      search: '?testHooks=1',
    })
    expect(target.__ghostboardTestHooks).toBeDefined()

    cleanup()

    expect(target.__ghostboardTestHooks).toBeUndefined()
    expect(Object.keys(target)).toEqual([])
  })

  it('leaves one interface bound to the same repository across the StrictMode cycle', async () => {
    const repository = makeRepository()
    const target = newTarget()

    const firstCleanup = installTestHooks({
      target,
      repository,
      isTestBuild: true,
      search: '?testHooks=1',
    })
    firstCleanup()

    const hooks = installTestHooks({
      target,
      repository,
      isTestBuild: true,
      search: '?testHooks=1',
    })
    expect(hooks).toBeTypeOf('function')

    expect(Object.keys(target)).toEqual(['__ghostboardTestHooks'])
    const installed = target.__ghostboardTestHooks!
    expect(Object.keys(installed).sort()).toEqual(['delayNextCall', 'failNextCall'])

    installed.failNextCall('listBoards', 'unavailable')
    const result = await repository.listBoards()

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.kind).toBe('unavailable')
      expect(result.error.message).toContain('Injected unavailable failure')
    }
  })
})
