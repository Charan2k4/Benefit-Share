/** Putting the website on the phone's home screen, like an app. */
import { useSyncExternalStore } from 'react'
import { isPhoneApp } from '@/phone/phoneApp'

interface InstallEvent extends Event {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let offer: InstallEvent | null = null
const listeners = new Set<() => void>()

function setOffer(event: InstallEvent | null) {
  offer = event
  listeners.forEach((listener) => listener())
}

export function startInstallable() {
  // Android and computers: the browser says when the app can be installed.
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    setOffer(event as InstallEvent)
  })
  window.addEventListener('appinstalled', () => setOffer(null))
  // Keeps the app's own files, see public/sw.js. `npm run dev` always needs the newest ones.
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch((error) => console.warn('The app cannot be opened offline.', error))
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const isIPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent)

/** How this phone can install the app: a button, instructions (iPhones have no button), or not at all. */
export function useInstall(): { way: 'button' | 'instructions' | null; install: () => Promise<void> } {
  const event = useSyncExternalStore(subscribe, () => offer)
  const install = async () => {
    if (!event) return
    await event.prompt()
    setOffer(null) // a browser lets us ask only once
  }
  if (isPhoneApp() || isInstalled()) return { way: null, install }
  return { way: event ? 'button' : isIPhone() ? 'instructions' : null, install }
}
