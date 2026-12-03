import type { ReactElement } from 'react'

import { AppProviders } from './app/AppProviders'
import { AppShell } from './app/AppShell'
import './App.css'

export default function App(): ReactElement {
  return (
    <AppProviders>
      <AppShell />
    </AppProviders>
  )
}
