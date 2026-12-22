import { describe, expect, it } from 'vitest'
import { accountDetailsSchema, loginSchema, normalizePhone, registerSchema } from '@/utils/validation'

const valid = {
  fullName: 'Lakshmi Devi',
  email: 'Lakshmi@Example.com',
  phone: '',
  preferredLanguage: 'en',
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
    [{ phone: '12345' }, 'validation.phoneInvalid'],
    [{ password: 'short1', confirmPassword: 'short1' }, 'validation.passwordLength'],
    [{ password: 'onlyletters', confirmPassword: 'onlyletters' }, 'validation.passwordLetterNumber'],
    [{ confirmPassword: 'different1' }, 'validation.passwordMismatch'],
    [{ preferredLanguage: 'xx' }, undefined],
  ])('rejects %o', (override, message) => {
    const result = registerSchema.safeParse({ ...valid, ...override })
    expect(result.success).toBe(false)
    if (message) expect(firstError(result)).toBe(message)
  })

  it('accepts phone numbers with spaces and dashes', () => {
    expect(accountDetailsSchema.safeParse({ fullName: 'Ravi', phone: '+91 98765-43210', preferredLanguage: 'hi' }).success).toBe(true)
    expect(normalizePhone('+91 (98765) 43210')).toBe('+919876543210')
  })

  it('requires both login fields', () => {
    expect(loginSchema.safeParse({ email: '', password: '' }).success).toBe(false)
  })
})
