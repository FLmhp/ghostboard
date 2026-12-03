import { Database, Wifi, WifiOff } from 'lucide-react'
import type { ReactElement } from 'react'

import type { ConnectivityState } from '../../types/connectivity'
import type { DataMode } from '../../types/data-mode'

export interface StatusBarProps {
  connectivity: ConnectivityState
  storage: 'memory' | 'device'
  syncEnabled: boolean
  pendingCount?: number
  failedCount?: number
  lastSyncedAt?: string
  syncError?: string | null
  onRetry?: () => void
}

export function StatusBar({
  connectivity,
  storage,
  syncEnabled,
  pendingCount,
  failedCount,
  lastSyncedAt,
  syncError,
  onRetry,
}: StatusBarProps): ReactElement {
  const online = connectivity === 'online'
  const NetworkIcon = online ? Wifi : WifiOff
  const dataMode: DataMode = syncEnabled ? 'sync-enabled' : 'local-demo'

  return (
    <footer className="status-bar" data-mode={dataMode}>
      <p className="status-item">
        <NetworkIcon className="status-icon" aria-hidden="true" size={14} />
        <span>{online ? 'ONLINE' : 'OFFLINE'}</span>
        <span className="status-detail">
          browser network is {online ? 'up' : 'down'}
        </span>
      </p>
      <p className="status-item">
        <Database className="status-icon" aria-hidden="true" size={14} />
        <span>{syncEnabled ? 'SYNC ENABLED' : 'LOCAL DEMO MODE'}</span>
      </p>
      {!syncEnabled && (
        <p className="status-detail status-note">
          {storage === 'memory'
            ? 'Posts are stored in memory on this device and are lost on reload.'
            : 'Posts are stored on this device and not sent to a server.'}
        </p>
      )}
      {pendingCount !== undefined && failedCount !== undefined && (
        <p className="status-detail status-note">Pending: {pendingCount} · Failed: {failedCount}</p>
      )}
      {syncEnabled && lastSyncedAt && (
        <p className="status-detail status-note">
          Last synced: <time dateTime={lastSyncedAt}>
            {lastSyncedAt.replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC')}
          </time>
        </p>
      )}
      {syncEnabled && syncError && (
        <p className="status-note status-message-error" role="alert">{syncError}</p>
      )}
      {syncEnabled && onRetry && (syncError || (failedCount ?? 0) > 0) && (
        <button type="button" className="retry-button" onClick={onRetry}>Retry sync</button>
      )}
    </footer>
  )
}
