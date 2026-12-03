import fc from 'fast-check'
import { expect, it } from 'vitest'

import { createConnectivityWatcher } from '../../src/features/sync/connectivity-watcher'
import type { ConnectivityState } from '../../src/types/connectivity'
import { fakeConnectivitySource } from '../unit/helpers/fake-connectivity-source'

// Feature: ghostboard-shell, Property 11: Connectivity state tracks the latest browser event
// Validates: Requirements 5.1, 5.2, 5.3, 5.4
it('Property 11: connectivity state tracks the latest browser event', () => {
  fc.assert(
    fc.property(
      fc.boolean(),
      fc.array(fc.boolean(), { maxLength: 30 }),
      (initiallyOnline, events) => {
        const source = fakeConnectivitySource(initiallyOnline)
        const states: ConnectivityState[] = []
        const unsubscribe = createConnectivityWatcher(source, (state) => states.push(state))

        expect(states).toEqual([initiallyOnline ? 'online' : 'offline'])

        for (const online of events) {
          source.dispatch(online ? 'online' : 'offline')
          expect(states.at(-1)).toBe(online ? 'online' : 'offline')
        }

        unsubscribe()
        const seen = states.length
        source.dispatch('online')
        source.dispatch('offline')
        expect(states).toHaveLength(seen)
      },
    ),
    { numRuns: 100 },
  )
})
