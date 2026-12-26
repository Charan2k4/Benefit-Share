import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import { loadLanguage } from '@/i18n'

// Pages are loaded on demand; with all files side by side that can take longer than one second.
configure({ asyncUtilTimeout: 5000 })

await loadLanguage('hi') // the app downloads it when somebody chooses it

// The language question has its own tests; everywhere else English is chosen.
beforeEach(() => localStorage.setItem('benefitshare.language', 'en'))

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
})
