import { describe, expect, it } from 'vitest'
import { accountDetailsSchema, agencyDetailsSchema, loginSchema, normalizePhone, registerSchema, splitList } from '@/utils/validation'

const valid = {
  fullName: 'Lakshmi Devi',
  email: 'Lakshmi@Example.com',
  password: 'secret123',
  confirmPassword: 'secret123',
}

const firstError = (result: { success: boolean; error?: { issues: { message: string }[] } }) => result.error?.issues[0]?.message

describe('registration validation', () => {
  it('accepts valid input and normalises the email', () => {
    const result = registerSchema.safeParse(valid)
    expect(result.success).toBe(true)
    expect(result.data?.email).toBe('lakshmi@example.com')
  })

  it.each([
    [{ fullName: 'A' }, 'validation.nameLength'],
    [{ email: 'not-an-email' }, 'validation.emailInvalid'],
    [{ password: 'short1', confirmPassword: 'short1' }, 'validation.passwordLength'],
    [{ password: 'onlyletters', confirmPassword: 'onlyletters' }, 'validation.passwordLetterNumber'],
    [{ confirmPassword: 'different1' }, 'validation.passwordMismatch'],
  ])('rejects %o', (override, message) => {
    const result = registerSchema.safeParse({ ...valid, ...override })
    expect(result.success).toBe(false)
    expect(firstError(result)).toBe(message)
  })

  it('accepts phone numbers with spaces and dashes', () => {
    expect(accountDetailsSchema.safeParse({ fullName: 'Ravi', phone: '+91 98765-43210', preferredLanguage: 'hi' }).success).toBe(true)
    expect(normalizePhone('+91 (98765) 43210')).toBe('+919876543210')
  })

  it('refuses unknown languages and wrong contact numbers', () => {
    const account = { fullName: 'Ravi', phone: '', preferredLanguage: 'hi' }
    expect(accountDetailsSchema.safeParse(account).success).toBe(true)
    expect(accountDetailsSchema.safeParse({ ...account, preferredLanguage: 'xx' }).success).toBe(false)
    expect(firstError(accountDetailsSchema.safeParse({ ...account, phone: '12345' }))).toBe('validation.phoneInvalid')
  })

  it('checks agency details the same way as the server', () => {
    const agency = { companyName: 'Helping Hands', contactPerson: 'Meera', contactPhone: '9812300000', city: 'Pune', serviceAreas: '', gstNumber: '27abcde1234f1z5' }
    expect(agencyDetailsSchema.safeParse(agency).success).toBe(true)
    expect(firstError(agencyDetailsSchema.safeParse({ ...agency, gstNumber: '123' }))).toBe('validation.gst')
    expect(firstError(agencyDetailsSchema.safeParse({ ...agency, contactPhone: '' }))).toBe('validation.required')
    expect(splitList(' Madhapur, ,Kondapur\nGachibowli ')).toEqual(['Madhapur', 'Kondapur', 'Gachibowli'])
  })

  it('requires both login fields', () => {
    expect(loginSchema.safeParse({ email: '', password: '' }).success).toBe(false)
  })
})
