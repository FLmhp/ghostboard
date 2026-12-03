import { AlertTriangle, CheckCircle2, Clock3, RefreshCw } from 'lucide-react'
import type { ReactElement } from 'react'

import type { SyncStatus } from '../../types/sync'

const BADGES: Record<SyncStatus, { label: string; Icon: typeof Clock3 }> = {
  pending: { label: 'PENDING', Icon: Clock3 },
  syncing: { label: 'SYNCING', Icon: RefreshCw },
  synced: { label: 'SYNCED', Icon: CheckCircle2 },
  failed: { label: 'FAILED', Icon: AlertTriangle },
}

export interface SyncBadgeProps {
  status: SyncStatus
}

export function SyncBadge({ status }: SyncBadgeProps): ReactElement {
  const { label, Icon } = BADGES[status]
  return (
    <span className={`sync-badge sync-badge-${status}`}>
      <Icon aria-hidden="true" size={14} />
      <span>{label}</span>
    </span>
  )
}
