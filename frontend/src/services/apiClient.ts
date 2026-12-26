import { saveFile } from '@/phone/phoneApp'
import { connection } from '@/services/connection'
import { demoSession } from '@/services/demoSession'
import { supabase } from '@/services/supabaseClient'
import { env } from '@/utils/env'

export interface FieldError {
  field: string
  message: string
}

/** Error returned by the backend ({"error": {code, message}}) or the network. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fields: FieldError[]

  constructor(status: number, code: string, message: string, fields: FieldError[] = []) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fields = fields
  }
}

type UnauthorizedHandler = () => void
let onUnauthorized: UnauthorizedHandler | null = null

/** AuthContext registers a handler that signs the user out when a session dies. */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  onUnauthorized = handler
}

async function getAccessToken(forceRefresh = false): Promise<string | null> {
  if (env.demoMode) return forceRefresh ? null : demoSession.token()
  if (!supabase) return null
  if (forceRefresh) {
    const { data } = await supabase.auth.refreshSession()
    return data.session?.access_token ?? null
  }
  // getSession() refreshes the token automatically when it is about to expire.
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  /** Send the user's access token (default true). */
  auth?: boolean
}

/** A free server that was asleep needs up to a minute for its first answer. */
const LONGEST_WAIT = 75_000
/** Answers of the server in front of ours while ours is away. */
const AWAY = [502, 503, 504]

const noConnection = () => new ApiError(0, 'network_error', 'There is no connection to BenefitShare. Nothing was saved. Please try again.')

async function send(path: string, options: RequestOptions, token: string | null): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  const stop = new AbortController()
  const clock = setTimeout(() => stop.abort(), LONGEST_WAIT)
  let response: Response
  try {
    response = await fetch(`${env.apiBaseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: stop.signal,
    })
  } catch {
    connection.lost()
    throw noConnection()
  } finally {
    clearTimeout(clock)
  }
  if (AWAY.includes(response.status)) {
    connection.lost()
    throw noConnection()
  }
  connection.worked()
  return response
}

async function toApiError(response: Response): Promise<ApiError> {
  try {
    const data = await response.json()
    const err = data?.error
    if (err?.code) return new ApiError(response.status, err.code, err.message ?? 'Request failed.', err.fields ?? [])
  } catch {
    // Body was not JSON (e.g. proxy error page).
  }
  return new ApiError(response.status, 'http_error', 'Something went wrong. Please try again.')
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const reads = (options.method ?? 'GET') === 'GET'
  try {
    const result = await askServer<T>(path, options)
    if (reads) connection.keep(path, result)
    else connection.forget()
    return result
  } catch (error) {
    // Without a connection, a page shows what it loaded before. A change is never kept back or repeated.
    const earlier = reads && error instanceof ApiError && error.code === 'network_error' ? connection.earlier(path) : null
    if (earlier) return earlier.value as T
    throw error
  }
}

async function askServer<T>(path: string, options: RequestOptions): Promise<T> {
  const useAuth = options.auth ?? true
  let response = await send(path, options, useAuth ? await getAccessToken() : null)

  // An expired access token gets one silent refresh-and-retry.
  if (response.status === 401 && useAuth) {
    const refreshed = await getAccessToken(true)
    if (refreshed) response = await send(path, options, refreshed)
    if (response.status === 401) {
      onUnauthorized?.()
    }
  }

  if (!response.ok) throw await toApiError(response)
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

/** Download a file from an authenticated endpoint and save it on the phone or computer. */
export async function apiDownload(path: string, fallbackName: string): Promise<void> {
  let response = await send(path, {}, await getAccessToken())
  if (response.status === 401) {
    const refreshed = await getAccessToken(true)
    if (refreshed) response = await send(path, {}, refreshed)
    if (response.status === 401) onUnauthorized?.()
  }
  if (!response.ok) throw await toApiError(response)
  const blob = await response.blob()
  const match = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')
  await saveFile(blob, match?.[1] ?? fallbackName)
}
