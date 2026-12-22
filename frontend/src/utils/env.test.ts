import { describe, expect, it } from 'vitest'
import { isPrivilegedKey, normalizeApiBase } from '@/utils/env'

const jwt = (payload: object) => `${btoa('{"alg":"HS256"}')}.${btoa(JSON.stringify(payload)).replace(/=+$/, '')}.signature`

describe('frontend environment', () => {
  it('refuses secret and service_role keys, accepts browser keys', () => {
    expect(isPrivilegedKey('sb_secret_abc123')).toBe(true)
    expect(isPrivilegedKey(jwt({ role: 'service_role' }))).toBe(true)
    expect(isPrivilegedKey(jwt({ role: 'anon' }))).toBe(false)
    expect(isPrivilegedKey('sb_publishable_abc123')).toBe(false)
    expect(isPrivilegedKey('not.a-valid.jwt')).toBe(false)
  })

  it('normalises the API base URL to end with /api/v1', () => {
    expect(normalizeApiBase(undefined)).toBe('/api/v1')
    expect(normalizeApiBase('http://localhost:8000')).toBe('http://localhost:8000/api/v1')
    expect(normalizeApiBase('http://localhost:8000/')).toBe('http://localhost:8000/api/v1')
    expect(normalizeApiBase('/api/v1')).toBe('/api/v1')
  })
})
