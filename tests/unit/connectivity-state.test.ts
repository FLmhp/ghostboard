import { describe, expect, it } from 'vitest'

import {
  createConnectivityWatcher,
  reduceConnectivityEvent,
} from '../../src/features/sync/connectivity-watcher'
import type { ConnectivityState } from '../../src/types/connectivity'
import { fakeConnectivitySource as createFakeSource } from './helpers/fake-connectivity-source'

describe('connectivity reducer', () => {
  it('maps online and offline events', () => {
    expect(reduceConnectivityEvent('online')).toBe('online')
    expect(reduceConnectivityEvent('offline')).toBe('offline')
  })
})

describe('connectivity watcher', () => {
  it.each([true, false])('reports the initial onLine value %s', (onLine) => {
    const source = createFakeSource(onLine)
    const states: ConnectivityState[] = []

    createConnectivityWatcher(source, (state) => states.push(state))

    expect(states).toEqual([onLine ? 'online' : 'offline'])
  })

  it('tracks dispatched events', () => {
    const source = createFakeSource(true)
    const states: ConnectivityState[] = []
    createConnectivityWatcher(source, (state) => states.push(state))

    source.dispatch('offline')
    source.dispatch('online')
    source.dispatch('offline')

    expect(states).toEqual(['online', 'offline', 'online', 'offline'])
  })

  it('removes both listeners on unsubscribe', () => {
    const source = createFakeSource(true)
    const states: ConnectivityState[] = []
    const unsubscribe = createConnectivityWatcher(source, (state) => states.push(state))

    expect(source.listenerCount('online')).toBe(1)
    expect(source.listenerCount('offline')).toBe(1)

    unsubscribe()

    expect(source.listenerCount('online')).toBe(0)
    expect(source.listenerCount('offline')).toBe(0)

    source.dispatch('offline')
    expect(states).toEqual(['online'])
  })
})
