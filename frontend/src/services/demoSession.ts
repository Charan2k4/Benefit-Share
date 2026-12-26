/** The demo website: which sample person is open. The server gives the key, and that key can only read. */
import type { Role } from '@/types/api'

const KEY = 'benefitshare.demo'

interface DemoSession {
  role: Role
  token: string
  expiresAt: string
}

function read(): DemoSession | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as DemoSession | null
    return value?.token && new Date(value.expiresAt).getTime() > Date.now() ? value : null
  } catch {
    return null
  }
}

export const demoSession = {
  token: () => read()?.token ?? null,
  save: (session: DemoSession) => sessionStorage.setItem(KEY, JSON.stringify(session)),
  clear: () => sessionStorage.removeItem(KEY),
}
