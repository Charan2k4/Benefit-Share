import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, apiRequest, setUnauthorizedHandler } from '@/services/apiClient'
import { connection } from '@/services/connection'

const auth = vi.hoisted(() => ({ getSession: vi.fn(), refreshSession: vi.fn() }))
vi.mock('@/services/supabaseClient', () => ({ supabase: { auth } }))

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('apiRequest', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    connection.forget()
    vi.stubGlobal('fetch', fetchMock)
    auth.getSession.mockResolvedValue({ data: { session: { access_token: 'access-1' } } })
    auth.refreshSession.mockResolvedValue({ data: { session: { access_token: 'access-2' } } })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
    setUnauthorizedHandler(null)
  })

  it('sends the access token as a Bearer header', async () => {
    fetchMock.mockResolvedValue(json(200, { ok: true }))
    await apiRequest('/me')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/me')
    expect(init.headers.Authorization).toBe('Bearer access-1')
  })

  it('does not send a token to public endpoints', async () => {
    fetchMock.mockResolvedValue(json(200, { status: 'ok' }))
    await apiRequest('/health', { auth: false })
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined()
  })

  it('refreshes an expired token once and retries', async () => {
    fetchMock.mockResolvedValueOnce(json(401, { error: { code: 'token_expired', message: 'expired' } }))
    fetchMock.mockResolvedValueOnce(json(200, { ok: true }))
    await expect(apiRequest('/me')).resolves.toEqual({ ok: true })
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer access-2')
  })

  it('signs the user out when the session cannot be refreshed', async () => {
    const onUnauthorized = vi.fn()
    setUnauthorizedHandler(onUnauthorized)
    fetchMock.mockResolvedValue(json(401, { error: { code: 'invalid_token', message: 'bad' } }))
    await expect(apiRequest('/me')).rejects.toMatchObject({ status: 401, code: 'invalid_token' })
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
  })

  it('turns backend errors into ApiError with field details', async () => {
    fetchMock.mockResolvedValue(
      json(422, { error: { code: 'validation_error', message: 'Invalid', fields: [{ field: 'phone', message: 'bad' }] } }),
    )
    const error = (await apiRequest('/me/profile', { method: 'PATCH', body: {} }).catch((e: unknown) => e)) as ApiError
    expect(error).toBeInstanceOf(ApiError)
    expect(error.fields).toEqual([{ field: 'phone', message: 'bad' }])
  })

  it('does not call the unauthorized handler for 403 (forbidden) responses', async () => {
    const onUnauthorized = vi.fn()
    setUnauthorizedHandler(onUnauthorized)
    fetchMock.mockResolvedValue(json(403, { error: { code: 'role_forbidden', message: 'no' } }))
    await expect(apiRequest('/society/dashboard')).rejects.toMatchObject({ status: 403 })
    expect(onUnauthorized).not.toHaveBeenCalled()
  })

  it('reports network failures clearly', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(apiRequest('/me')).rejects.toMatchObject({ status: 0, code: 'network_error' })
  })

  it('shows earlier information again while there is no connection, but never pretends that a change was saved', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { name: 'Lakshmi' })).mockRejectedValue(new TypeError('Failed to fetch'))
    await apiRequest('/me')
    await expect(apiRequest('/me')).resolves.toEqual({ name: 'Lakshmi' })
    await expect(apiRequest('/workers')).rejects.toMatchObject({ code: 'network_error' })
    const calls = fetchMock.mock.calls.length
    await expect(apiRequest('/me/profile', { method: 'PATCH', body: {} })).rejects.toMatchObject({ code: 'network_error' })
    // One try only: a change is never sent again by itself.
    expect(fetchMock.mock.calls.length).toBe(calls + 1)
  })

  it('forgets earlier information after logging out', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { name: 'Lakshmi' })).mockRejectedValue(new TypeError('Failed to fetch'))
    await apiRequest('/me')
    connection.forget()
    await expect(apiRequest('/me')).rejects.toMatchObject({ code: 'network_error' })
  })
})
