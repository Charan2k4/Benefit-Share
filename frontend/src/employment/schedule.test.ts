import { beforeEach, describe, expect, it } from 'vitest'
import { daysText, readSlots, slotText } from '@/employment/schedule'
import { codeFromScan, householdLink } from '@/utils/householdCode'
import { invitedTo } from '@/utils/remember'
import { parseHours } from '@/utils/money'
import { startPath } from '@/utils/roles'

describe('working days and times', () => {
  it('writes days the way people say them', () => {
    expect(daysText([1, 2, 3, 4, 5, 6], 'en', 'Every day')).toBe('Mon – Sat')
    expect(daysText([5, 1, 3], 'en', 'Every day')).toBe('Mon, Wed, Fri')
    expect(daysText([6, 7], 'en', 'Every day')).toBe('Sat, Sun')
    expect(daysText([1, 2, 3, 4, 5, 6, 7], 'en', 'Every day')).toBe('Every day')
    expect(daysText([1, 2, 3], 'hi', 'हर दिन')).toBe('सोम – बुध')
  })

  it('writes one visit in a line', () => {
    expect(slotText({ weekdays: [1, 2, 3], start_time: '08:00', end_time: '17:30' }, 'en', '').toLowerCase()).toBe('mon – wed, 8:00 am – 5:30 pm')
  })

  it('reads the form: nothing, a mistake, or the visits', () => {
    const slot = { weekdays: [2, 1], start: '08:00', end: '11:00' }
    expect(readSlots([{ ...slot, start: '', end: '' }])).toBeNull()
    expect(readSlots([{ ...slot, end: '' }])).toEqual({ error: 'schedule.missing' })
    expect(readSlots([{ ...slot, weekdays: [] }])).toEqual({ error: 'schedule.missing' })
    expect(readSlots([{ ...slot, end: '08:00' }])).toEqual({ error: 'schedule.sameTime' })
    expect(readSlots([slot])).toEqual({ slots: [{ weekdays: [1, 2], start_time: '08:00', end_time: '11:00' }] })
  })

  it.each([
    ['2', '2'],
    [' 1.5 ', '1.5'],
    ['1,25', '1.25'],
    ['0', null],
    ['301', null],
    ['1.234', null],
    ['two', null],
    ['-1', null],
  ])('reads %j extra hours as %j', (typed, expected) => expect(parseHours(typed)).toBe(expected))
})

describe('household links and QR codes', () => {
  beforeEach(() => localStorage.clear())

  it.each([
    ['https://benefitshare.example/connect/ABCD2345', 'ABCD2345'],
    ['http://localhost:5173/connect/abcd-2345/', 'ABCD2345'],
    ['ABCD2345', 'ABCD2345'],
    ['abcd 2345', 'ABCD2345'],
    ['https://benefitshare.example/connect/SHORT', null],
    ['https://example.com/pay?to=ABCD2345', null],
    ['upi://pay?pa=someone@bank', null],
    ['', null],
  ])('reads %j as %j', (text, expected) => expect(codeFromScan(text)).toBe(expected))

  it('a printed QR code can be read again', async () => {
    const { default: qrcode } = await import('qrcode')
    const { default: jsQR } = await import('jsqr')
    const { modules } = qrcode.create(householdLink('ABCD2345'), { errorCorrectionLevel: 'M' })
    // Draw it like QrCode.tsx does: 4 empty modules around it, here 6 pixels per module.
    const scale = 6
    const side = (modules.size + 8) * scale
    const pixels = new Uint8ClampedArray(side * side * 4).fill(255)
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const [row, column] = [Math.floor(y / scale) - 4, Math.floor(x / scale) - 4]
        const dark = row >= 0 && column >= 0 && row < modules.size && column < modules.size && modules.get(row, column)
        if (dark) pixels.fill(0, (y * side + x) * 4, (y * side + x) * 4 + 3)
      }
    }
    const text = jsQR(pixels, side, side)?.data ?? ''
    expect(text).toBe(householdLink('ABCD2345'))
    expect(codeFromScan(text)).toBe('ABCD2345')
  })

  it('remembers an invitation for one day', () => {
    invitedTo.save('ABCD2345', 1_000)
    expect(invitedTo.read(2_000)).toBe('ABCD2345')
    expect(invitedTo.read(1_000 + 25 * 60 * 60_000)).toBeNull()
    invitedTo.clear()
    expect(invitedTo.read(2_000)).toBeNull()
    localStorage.setItem('benefitshare.householdCode', '{broken')
    expect(invitedTo.read()).toBeNull()
  })

  it('opens the right page after the login', () => {
    expect(startPath('worker')).toBe('/worker/dashboard')
    expect(startPath('worker', '/worker/work/emp-1')).toBe('/worker/work/emp-1')
    expect(startPath('worker', '/employer/workers')).toBe('/worker/dashboard')
    expect(startPath('employer', 'https://evil.example')).toBe('/employer/dashboard')
    expect(startPath('employer', '//evil.example/employer/')).toBe('/employer/dashboard')
    // One link of /delete-account serves societies and agencies.
    expect(startPath('staffing_agency', '/society/close-account')).toBe('/agency/close-account')
    expect(startPath('operator', '/society/close-account')).toBe('/operator/dashboard')
    invitedTo.save('ABCD2345')
    expect(startPath('worker')).toBe('/worker/work?code=ABCD2345')
    expect(startPath('employer')).toBe('/employer/dashboard')
  })
})
