import type { ConnectivityState } from '../../types/connectivity'

export type ConnectivityEvent = 'online' | 'offline'

export interface ConnectivityEventSource {
  readonly onLine: boolean
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

export function reduceConnectivityEvent(event: ConnectivityEvent): ConnectivityState {
  return event === 'online' ? 'online' : 'offline'
}

export function readConnectivityState(source: { readonly onLine: boolean }): ConnectivityState {
  return source.onLine ? 'online' : 'offline'
}

/**
 * Reports the current browser connectivity immediately and after every
 * online/offline event. Returns an unsubscribe that removes both listeners.
 */
export function createConnectivityWatcher(
  source: ConnectivityEventSource,
  onChange: (state: ConnectivityState) => void = () => {},
): () => void {
  const handleOnline = () => {
    onChange(reduceConnectivityEvent('online'))
  }
  const handleOffline = () => {
    onChange(reduceConnectivityEvent('offline'))
  }

  onChange(readConnectivityState(source))
  source.addEventListener('online', handleOnline)
  source.addEventListener('offline', handleOffline)

  return () => {
    source.removeEventListener('online', handleOnline)
    source.removeEventListener('offline', handleOffline)
  }
}
