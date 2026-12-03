import type { MockRepositoryTestHooks } from '../db/repositories/mock-repository'

export interface TestHooksTarget {
  __ghostboardTestHooks?: MockRepositoryTestHooks
}

declare global {
  interface Window {
    __ghostboardTestHooks?: MockRepositoryTestHooks
  }
}

export interface InstallTestHooksOptions {
  target: TestHooksTarget
  repository: MockRepositoryTestHooks
  isTestBuild: boolean
  search: string
}

/**
 * Installs the Test_Hooks_Interface only in a Test_Build whose URL carries
 * ?testHooks=1. Returns a cleanup that removes the property again.
 */
export function installTestHooks({
  target,
  repository,
  isTestBuild,
  search,
}: InstallTestHooksOptions): () => void {
  if (!isTestBuild || new URLSearchParams(search).get('testHooks') !== '1') {
    return () => {}
  }

  target.__ghostboardTestHooks = {
    failNextCall: repository.failNextCall,
    delayNextCall: repository.delayNextCall,
  }
  return () => {
    delete target.__ghostboardTestHooks
  }
}
