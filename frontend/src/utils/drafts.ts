/**
 * What somebody typed into a long form and has not sent yet. It is kept in this
 * window only (sessionStorage), for a page that reloads or a wrong tap, and is
 * gone after sending, logging out or closing the app. A draft is never sent on
 * its own: the form says that it is not sent yet.
 */
const PREFIX = 'benefitshare.draft.'

export const drafts = {
  read<T>(name: string): T | null {
    try {
      return JSON.parse(sessionStorage.getItem(PREFIX + name) ?? 'null') as T | null
    } catch {
      return null
    }
  },
  save: (name: string, value: unknown) => sessionStorage.setItem(PREFIX + name, JSON.stringify(value)),
  clear: (name: string) => sessionStorage.removeItem(PREFIX + name),
  clearAll() {
    if (typeof sessionStorage === 'undefined') return
    Object.keys(sessionStorage)
      .filter((key) => key.startsWith(PREFIX))
      .forEach((key) => sessionStorage.removeItem(key))
  },
}
