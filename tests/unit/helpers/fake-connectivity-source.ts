export interface FakeConnectivitySource {
  onLine: boolean
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
  dispatch(type: 'online' | 'offline'): void
  listenerCount(type: string): number
}

export function fakeConnectivitySource(onLine: boolean): FakeConnectivitySource {
  const listeners = new Map<string, Set<() => void>>()
  return {
    onLine,
    addEventListener(type, listener) {
      const set = listeners.get(type) ?? new Set<() => void>()
      set.add(listener)
      listeners.set(type, set)
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener)
    },
    dispatch(type) {
      for (const listener of [...(listeners.get(type) ?? [])]) {
        listener()
      }
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0
    },
  }
}
