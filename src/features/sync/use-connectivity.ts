import { useEffect, useState } from 'react'

import type { ConnectivityState } from '../../types/connectivity'
import {
  createConnectivityWatcher,
  readConnectivityState,
  type ConnectivityEventSource,
} from './connectivity-watcher'

function browserConnectivitySource(): ConnectivityEventSource {
  return {
    onLine: navigator.onLine,
    addEventListener: (type, listener) => window.addEventListener(type, listener),
    removeEventListener: (type, listener) => window.removeEventListener(type, listener),
  }
}

export function useConnectivity(): ConnectivityState {
  const [connectivity, setConnectivity] = useState<ConnectivityState>(() =>
    readConnectivityState(navigator),
  )

  useEffect(() => createConnectivityWatcher(browserConnectivitySource(), setConnectivity), [])

  return connectivity
}
