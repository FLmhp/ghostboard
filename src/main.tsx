import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App.tsx'

// The worker exists only in a standard production build. Development and mock
// builds never install one, and the dev stub is a safe no-op.
const isMockRepository = import.meta.env.VITE_GHOSTBOARD_REPOSITORY === 'mock'

if (import.meta.env.PROD && !isMockRepository) {
  registerSW({ immediate: true })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
