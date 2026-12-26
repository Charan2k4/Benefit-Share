/**
 * Is the server reachable? One place knows it, so a lost connection shows one
 * calm line instead of an error on every part of the page.
 *
 * Pages that were open stay readable: what was loaded is kept in the memory of
 * the page (never on the phone, because it contains salaries) and is shown
 * again with the time it was loaded. Nothing is saved while the server is away.
 */
import { useSyncExternalStore } from 'react'
import { env } from '@/utils/env'

export interface Connection {
  reachable: boolean
  /** Old information is on the screen: when it was loaded. */
  loadedAt: number | null
}

const CHECK_EVERY = 15_000
const MAX_KEPT = 80
const FINE: Connection = { reachable: true, loadedAt: null }

let state = FINE
let timer: ReturnType<typeof setInterval> | null = null
const listeners = new Set<() => void>()
const kept = new Map<string, { value: unknown; at: number }>()

function change(next: Connection) {
  state = next
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const connection = {
  isReachable: () => state.reachable,

  /** The server answered. */
  worked() {
    if (timer) clearInterval(timer)
    timer = null
    if (!state.reachable) change(FINE)
  },

  /** It did not. From now on it is asked again and again, quietly. */
  lost() {
    if (state.reachable) change({ reachable: false, loadedAt: null })
    timer ??= setInterval(() => document.visibilityState === 'visible' && void connection.check(), CHECK_EVERY)
  },

  async check(): Promise<boolean> {
    try {
      const response = await fetch(`${env.apiBaseUrl}/health`, { headers: { Accept: 'application/json' } })
      if (!response.ok) return false
      connection.worked()
      return true
    } catch {
      return false
    }
  },

  /** Remember an answer, for the case that the connection breaks. */
  keep(path: string, value: unknown) {
    kept.delete(path)
    kept.set(path, { value, at: Date.now() })
    if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value as string)
  },

  /** What was loaded earlier for this address. The page then says how old it is. */
  earlier(path: string): { value: unknown } | null {
    const found = kept.get(path)
    if (!found) return null
    change({ reachable: false, loadedAt: Math.min(state.loadedAt ?? found.at, found.at) })
    return found
  },

  /** After a change or a logout, nothing old may be shown. */
  forget: () => kept.clear(),

  /** Calls back when the server is reachable again. */
  onReturn(callback: () => void) {
    let was = state.reachable
    return subscribe(() => {
      if (state.reachable && !was) callback()
      was = state.reachable
    })
  },
}

if (typeof window !== 'undefined') window.addEventListener('online', () => !state.reachable && void connection.check())

export const useConnection = () => useSyncExternalStore(subscribe, () => state)
