import { describe, expect, it } from 'vitest'
import { cn } from '@/utils/cn'
import { codeRequests, MAX_CODES_PER_HOUR, RESEND_SECONDS } from '@/utils/codeRequests'
import { formatPhone, splitPhone, toMobileNumber } from '@/utils/phone'

describe('phone numbers', () => {
  it.each([
    ['+91', '9876543210', '+919876543210'],
    ['+91', '098765 43210', '+919876543210'],
    ['+91', '91 98765-43210', '+919876543210'],
    ['+91', '+91 (98765) 43210', '+919876543210'],
    ['+91', '00977 9812345678', '+9779812345678'],
    ['+977', '9812345678', '+9779812345678'],
    ['+44', '07400 123456', '+447400123456'],
  ])('%s %s becomes %s', (code, typed, expected) => {
    expect(toMobileNumber(code, typed)).toBe(expected)
  })

  it.each([
    ['+91', ''],
    ['+91', '12345'],
    ['+91', '1234567890'], // Indian mobile numbers start with 6 to 9
    ['+91', '98765432101'],
    ['+91', 'nine'],
    ['+44', '123'],
  ])('refuses %s %s', (code, typed) => {
    expect(toMobileNumber(code, typed)).toBeNull()
  })

  it('splits and formats stored numbers', () => {
    expect(splitPhone('+9779812345678')).toEqual({ code: '+977', number: '9812345678' })
    expect(splitPhone(null)).toEqual({ code: '+91', number: '' })
    expect(formatPhone('+919876543210')).toBe('+91 98765 43210')
    expect(formatPhone('+447400123456')).toBe('+44 7400123456')
    expect(formatPhone(null)).toBe('')
  })
})

describe('code requests', () => {
  const phone = '+919876543210'
  const start = 1_800_000_000_000

  it('counts the pause and limits codes per hour', () => {
    expect(codeRequests.waitSeconds(phone, start)).toBe(0)
    codeRequests.recordSent('login', phone, start)
    expect(codeRequests.waitSeconds(phone, start + 10_000)).toBe(RESEND_SECONDS - 10)
    expect(codeRequests.waitSeconds('+919999999999', start + 10_000)).toBe(0)
    for (let i = 1; i < MAX_CODES_PER_HOUR; i++) codeRequests.recordSent('login', phone, start + i * 60_000)
    expect(codeRequests.tooMany(phone, start + 6 * 60_000)).toBe(true)
    expect(codeRequests.tooMany(phone, start + 61 * 60_000 + 5 * 60_000)).toBe(false)
  })

  it('remembers the number that waits for a code, for a short time and one purpose', () => {
    codeRequests.recordSent('login', phone, start)
    expect(codeRequests.pending('login', start + 1000)).toBe(phone)
    expect(codeRequests.pending('change', start + 1000)).toBeNull()
    expect(codeRequests.pending('login', start + 11 * 60_000)).toBeNull()
    codeRequests.close()
    expect(codeRequests.pending('login', start + 1000)).toBeNull()
    expect(codeRequests.waitSeconds(phone, start + 1000)).toBe(RESEND_SECONDS - 1)
  })

  it('survives damaged storage', () => {
    localStorage.setItem('benefitshare.codeRequest', '{broken')
    expect(codeRequests.pending('login')).toBeNull()
  })
})

describe('cn', () => {
  it('lets the last class win, so no text becomes invisible on its background', () => {
    expect(cn('bg-white text-ink', 'bg-brand-700 text-white')).toBe('bg-brand-700 text-white')
    expect(cn('p-2', false, null, undefined, 'm-1')).toBe('p-2 m-1')
  })
})
