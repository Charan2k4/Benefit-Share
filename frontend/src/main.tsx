import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from '@/App'
import { loadLanguage } from '@/i18n'
import '@/index.css'
import { startInstallable } from '@/phone/installable'
import { isPhoneApp, startPhoneApp } from '@/phone/phoneApp'
import { reloadAfterUpdate } from '@/utils/appUpdate'
import { storedLanguage } from '@/utils/language'

reloadAfterUpdate()

const start = () => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  if (isPhoneApp()) void startPhoneApp()
  else startInstallable()
}

// The words come first, so nobody sees the first screen in the wrong language.
loadLanguage(storedLanguage() ?? 'en').then(start, start)
