import type { Page } from '@playwright/test'

import type { MockRepositoryTestHooks } from '../../../src/db/repositories/mock-repository'

export type MockOperation = 'listBoards' | 'listPostsByBoard' | 'createPost'

export type InjectedErrorKind = 'validation' | 'not-found' | 'unavailable'

export type PendingMockAction =
  | { type: 'delay'; operation: MockOperation; ms: number }
  | { type: 'fail'; operation: MockOperation; kind: InjectedErrorKind }

interface MockControlsApi {
  queue(action: PendingMockAction): void
}

declare global {
  interface Window {
    __ghostboardTestHooks?: MockRepositoryTestHooks
    __ghostboardMockControls?: MockControlsApi
  }
}

/**
 * Installs the Test_Hooks_Interface as a configurable accessor before the app
 * boots, so queued injections run the instant `installTestHooks` assigns the
 * live repository interface. This is required for the very first read:
 * `useBoards` defers its first `listBoards` call by one microtask, and the
 * provider's effect installs the hooks before that microtask runs.
 *
 * Actions are applied in install order against the surviving repository. Extra
 * actions can be queued later through `window.__ghostboardMockControls`.
 */
export async function installMockControls(
  page: Page,
  actions: PendingMockAction[] = [],
): Promise<void> {
  await page.addInitScript((pending: PendingMockAction[]) => {
    const queue = [...pending]
    let live: Window['__ghostboardTestHooks']

    const apply = (
      hooks: NonNullable<Window['__ghostboardTestHooks']>,
      action: PendingMockAction,
    ): void => {
      if (action.type === 'delay') {
        hooks.delayNextCall(action.operation, action.ms)
      } else {
        hooks.failNextCall(action.operation, action.kind)
      }
    }

    const controls: MockControlsApi = {
      queue(action) {
        if (live === undefined) {
          queue.push(action)
        } else {
          apply(live, action)
        }
      },
    }

    Object.defineProperty(window, '__ghostboardMockControls', {
      configurable: true,
      value: controls,
    })
    Object.defineProperty(window, '__ghostboardTestHooks', {
      configurable: true,
      get: () => live,
      set: (value: NonNullable<Window['__ghostboardTestHooks']>) => {
        live = value
        for (const action of queue.splice(0)) {
          apply(value, action)
        }
      },
    })
  }, actions)
}

/**
 * Waits until the provider's effect has installed the interface. In the dev
 * server React StrictMode deletes and re-adds the property during its
 * mount/cleanup/remount cycle, so wait for the final, functional interface.
 */
export async function waitForMockHooks(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const hooks = window.__ghostboardTestHooks
    return typeof hooks?.failNextCall === 'function' && typeof hooks?.delayNextCall === 'function'
  })
}

async function queueRuntimeAction(page: Page, action: PendingMockAction): Promise<void> {
  await page.evaluate((queued) => {
    const controls = window.__ghostboardMockControls
    const hooks = window.__ghostboardTestHooks
    if (controls !== undefined) {
      controls.queue(queued)
      return
    }
    if (hooks === undefined) {
      throw new Error('GhostBoard test hooks are not installed')
    }
    if (queued.type === 'delay') {
      hooks.delayNextCall(queued.operation, queued.ms)
    } else {
      hooks.failNextCall(queued.operation, queued.kind)
    }
  }, action)
}

export async function queueMockDelay(
  page: Page,
  operation: MockOperation,
  ms: number,
): Promise<void> {
  await queueRuntimeAction(page, { type: 'delay', operation, ms })
}

export async function queueMockFailure(
  page: Page,
  operation: MockOperation,
  kind: InjectedErrorKind,
): Promise<void> {
  await queueRuntimeAction(page, { type: 'fail', operation, kind })
}
