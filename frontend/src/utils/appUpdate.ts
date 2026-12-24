const KEY = 'benefitshare.reloaded-at'
const PAUSE = 60_000

/**
 * After a new version is published, the parts of the old one are gone. A page
 * that was open since before then loads the new version instead of failing.
 */
export function reloadAfterUpdate() {
  window.addEventListener('vite:preloadError', (event) => {
    // Only once in a while: without a connection, loading again would not help.
    const last = Number(sessionStorage.getItem(KEY) ?? 0)
    if (!navigator.onLine || Date.now() - last < PAUSE) return
    event.preventDefault()
    sessionStorage.setItem(KEY, String(Date.now()))
    window.location.reload()
  })
}
