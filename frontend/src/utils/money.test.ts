import { describe, expect, it } from 'vitest'
import { newClientReference } from '@/utils/clientRef'
import { employmentMonths, formatMoney, formatMonth, parseAmount, recentMonths } from '@/utils/money'

describe('money helpers', () => {
  it('formats rupees in the Indian style, keeping paise only when present', () => {
    expect(formatMoney('125000.00')).toBe('₹1,25,000')
    expect(formatMoney('99.50')).toBe('₹99.50')
    expect(formatMoney('-500.00')).toBe('-₹500')
  })

  it('accepts amounts as people type them and rejects invalid ones', () => {
    expect(parseAmount('12,000')).toBe('12000')
    expect(parseAmount('₹ 500.5')).toBe('500.5')
    expect(parseAmount('0')).toBeNull()
    expect(parseAmount('-100')).toBeNull()
    expect(parseAmount('-100', { allowNegative: true })).toBe('-100')
    expect(parseAmount('−250', { allowNegative: true })).toBe('-250')
    expect(parseAmount('10.999')).toBeNull()
    expect(parseAmount('abc')).toBeNull()
    expect(parseAmount('10000001')).toBeNull()
  })

  it('lists months newest first across a year boundary', () => {
    expect(recentMonths(3, '2027-01')).toEqual(['2027-01', '2026-12', '2026-11'])
  })

  it('limits employment months to the employment period', () => {
    expect(employmentMonths('2024-03-15', '2024-05-02')).toEqual(['2024-05', '2024-04', '2024-03'])
  })

  it('formats a salary month', () => {
    expect(formatMonth('2026-12')).toBe('December 2026')
    expect(formatMonth('2026-12-01', 'hi')).toContain('2026')
  })

  it('creates a new UUID for each money form', () => {
    const a = newClientReference()
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(newClientReference()).not.toBe(a)
  })
})
