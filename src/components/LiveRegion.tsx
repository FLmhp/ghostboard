import type { ReactElement } from 'react'

export interface LiveRegionProps {
  message: string
  messageKey?: string
}

/** Always present in the DOM so assistive technology has it registered early. */
export function LiveRegion({ message, messageKey }: LiveRegionProps): ReactElement {
  return (
    <p className="visually-hidden" aria-live="polite" aria-atomic="true">
      <span key={messageKey}>{message}</span>
    </p>
  )
}
