/** Employment Passport: the worker's page and the page behind a link. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PassportPage } from '@/passport/PassportPage'
import { SharedPassportPage } from '@/passport/SharedPassportPage'
import { ApiError } from '@/services/apiClient'
import { freezeToday, renderWithProviders, signedInAs } from '@/test/render'
import type { Passport, PassportShare } from '@/types/api'

const api = vi.hoisted(() => ({
  passport: vi.fn(),
  passportShares: vi.fn(),
  sharePassport: vi.fn(),
  stopPassportShare: vi.fn(),
  sharedPassport: vi.fn(),
  health: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

const passport: Passport = {
  worker_name: 'Lakshmi Devi',
  location: 'Madhapur, Hyderabad',
  about: null,
  phone_verified: true,
  member_since: '2026-01-10',
  months_of_work: 11,
  includes_salary: false,
  jobs: [
    {
      reference: 'BS-7F3A',
      household: 'Kumar family',
      city: 'Hyderabad',
      work_description: 'Cooking and cleaning',
      start_date: '2026-02-01',
      end_date: null,
      confirmed_on: '2026-02-02',
      worker_agreed: true,
      days_confirmed: 120,
      monthly_salary: null,
    },
  ],
  expires_at: null,
}
const withSalary = { ...passport, includes_salary: true, jobs: [{ ...passport.jobs[0], monthly_salary: '12000.00' }] }
const share: PassportShare = {
  id: 'share-1',
  shared_with: 'Mrs. Rao',
  includes_salary: false,
  created_at: '2026-12-10T06:00:00Z',
  expires_at: '2026-12-17T06:00:00Z',
  works: true,
  views: 2,
  last_viewed_at: '2026-12-11T06:00:00Z',
}
const TOKEN = 'a-secret-token-that-is-long-enough'

beforeEach(() => {
  vi.resetAllMocks()
  freezeToday()
  api.passport.mockImplementation(async (salary: boolean) => (salary ? withSalary : passport))
  api.passportShares.mockResolvedValue([])
  api.health.mockResolvedValue({ status: 'ok' })
})
afterEach(() => vi.useRealTimers())

describe("the worker's own page", () => {
  const show = () => renderWithProviders(<PassportPage />, { auth: signedInAs('worker') })

  it('makes a link for seven days without the salary, unless the worker chooses otherwise', async () => {
    const user = userEvent.setup()
    show()
    expect(await screen.findByRole('radio', { name: '7 days' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /also show my salary/i })).not.toBeChecked()
    expect(await screen.findByText('Cooking and cleaning')).toBeInTheDocument()
    expect(screen.queryByText(/₹12,000/)).not.toBeInTheDocument()

    api.sharePassport.mockResolvedValue({ ...share, token: TOKEN })
    await user.type(screen.getByLabelText(/who is it for/i), ' Mrs. Rao ')
    await user.click(screen.getByRole('button', { name: 'Make a link' }))
    expect(api.sharePassport).toHaveBeenCalledWith({ days: 7, include_salary: false, shared_with: 'Mrs. Rao' })

    const link = `${window.location.origin}/passport/${TOKEN}`
    expect(await screen.findByText('Your link is ready')).toBeInTheDocument()
    expect(screen.getByText(/works until 17 dec 2026.*you will not see the link again/i)).toBeInTheDocument()
    expect(screen.getByText(link)).toBeInTheDocument()
    const whatsapp = new URL(screen.getByRole('link', { name: 'Send on WhatsApp' }).getAttribute('href')!)
    expect(whatsapp.origin).toBe('https://wa.me')
    expect(whatsapp.searchParams.get('text')).toContain(link)

    await user.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(await navigator.clipboard.readText()).toBe(link)

    await user.click(screen.getByRole('button', { name: 'Make another link' }))
    expect(screen.queryByText(link)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Make a link' })).toBeInTheDocument()
  })

  it('shows in the preview exactly what the link will show', async () => {
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('checkbox', { name: /also show my salary/i }))
    expect(await screen.findByText('Salary: ₹12,000 a month')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: '1 day' }))
    api.sharePassport.mockResolvedValue({ ...share, includes_salary: true, token: TOKEN })
    await user.click(screen.getByRole('button', { name: 'Make a link' }))
    expect(api.sharePassport).toHaveBeenCalledWith({ days: 1, include_salary: true, shared_with: null })
  })

  it('lists the links and stops one', async () => {
    const user = userEvent.setup()
    api.passportShares.mockResolvedValue([share, { ...share, id: 'share-2', shared_with: null, includes_salary: true, works: false }])
    show()
    const row = (await screen.findByText('For Mrs. Rao')).closest('li')!
    expect(within(row).getByText('Works until 17 Dec 2026.')).toBeInTheDocument()
    expect(within(row).getByText('Times opened: 2')).toBeInTheDocument()
    const old = screen.getByText('Link from 10 Dec 2026').closest('li')!
    expect(within(old).getByText('Does not work any more.')).toBeInTheDocument()
    expect(within(old).getByText('Shows your salary.')).toBeInTheDocument()
    expect(within(old).queryByRole('button')).not.toBeInTheDocument()

    api.stopPassportShare.mockResolvedValue(undefined)
    api.passportShares.mockResolvedValue([{ ...share, works: false }])
    await user.click(within(row).getByRole('button', { name: 'Stop this link' }))
    await user.click(within(row).getByRole('button', { name: 'Stop this link' }))
    expect(api.stopPassportShare).toHaveBeenCalledWith('share-1')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop this link' })).not.toBeInTheDocument())
  })

  it('offers no link while there is no confirmed work', async () => {
    api.passport.mockResolvedValue({ ...passport, jobs: [], months_of_work: 0 })
    show()
    expect(await screen.findByText('No confirmed work yet')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Make a link' })).not.toBeInTheDocument()
  })
})

describe('the page behind a link', () => {
  const open = () =>
    renderWithProviders(
      <Routes>
        <Route path="/passport/:token" element={<SharedPassportPage />} />
      </Routes>,
      { route: `/passport/${TOKEN}` },
    )

  it('opens without logging in and says how long it works', async () => {
    api.sharedPassport.mockResolvedValue({ ...passport, expires_at: '2026-12-17T06:00:00Z' })
    const { unmount } = open()
    expect(await screen.findByText('Lakshmi Devi shared this page with you. It works until 17 Dec 2026.')).toBeInTheDocument()
    expect(api.sharedPassport).toHaveBeenCalledWith(TOKEN)
    expect(screen.getByText('Months of confirmed work: 11')).toBeInTheDocument()
    expect(screen.getByText('Since 1 Feb 2026')).toBeInTheDocument()
    expect(screen.getByText(/has not checked identity papers/i)).toBeInTheDocument()
    // Search engines and other sites do not learn the address.
    const meta = (name: string) => document.head.querySelector(`meta[name="${name}"]`)?.getAttribute('content')
    expect(meta('robots')).toBe('noindex, nofollow')
    expect(meta('referrer')).toBe('no-referrer')
    unmount()
    expect(meta('robots')).toBeUndefined()
  })

  it.each([404, 422])('explains a link that does not work any more (%i)', async (status) => {
    api.sharedPassport.mockRejectedValue(new ApiError(status, 'passport_link_invalid', 'This link does not work any more.'))
    open()
    expect(await screen.findByText('Ask the worker for a new link.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument()
  })

  it('can be tried again when the connection failed', async () => {
    api.sharedPassport.mockRejectedValueOnce(new ApiError(0, 'network_error', 'No connection.')).mockResolvedValue({ ...passport, expires_at: '2026-12-17T06:00:00Z' })
    open()
    fireEvent.click(await screen.findByRole('button', { name: /try again/i }))
    expect(await screen.findByText('Lakshmi Devi')).toBeInTheDocument()
  })
})
