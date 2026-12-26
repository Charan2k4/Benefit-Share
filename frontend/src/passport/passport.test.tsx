/** Employment Passport: the worker's page and the page behind a link. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PassportPage } from '@/passport/PassportPage'
import { SharedPassportPage } from '@/passport/SharedPassportPage'
import { ApiError } from '@/services/apiClient'
import { freezeToday, renderWithProviders, signedInAs } from '@/test/render'
import type { Passport, PassportChoice, PassportShare } from '@/types/api'

const api = vi.hoisted(() => ({
  passport: vi.fn(),
  previewPassport: vi.fn(),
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
      id: 'job-1',
      entered_by: 'employer',
      state: 'confirmed',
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
    {
      id: 'job-2',
      entered_by: 'worker',
      state: 'own',
      reference: null,
      household: 'Rao family',
      city: null,
      work_description: 'Child care',
      start_date: '2024-01-01',
      end_date: '2025-12-31',
      confirmed_on: null,
      worker_agreed: true,
      days_confirmed: null,
      monthly_salary: null,
    },
  ],
  expires_at: null,
}
/** What the server shows for a choice: nothing the worker did not tick. */
const chosen = ({ job_ids, sections, include_salary }: PassportChoice): Passport => ({
  ...passport,
  location: sections.includes('location') ? passport.location : null,
  includes_salary: include_salary,
  jobs: passport.jobs.filter((job) => job_ids.includes(job.id)).map((job) => ({ ...job, monthly_salary: include_salary ? '12000.00' : null })),
})
const share: PassportShare = {
  id: 'share-1',
  shared_with: 'Mrs. Rao',
  includes_salary: false,
  sections: ['attendance'],
  jobs: 1,
  revoked_at: null,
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
  api.passport.mockResolvedValue(passport)
  api.previewPassport.mockImplementation(async (choice: PassportChoice) => chosen(choice))
  api.passportShares.mockResolvedValue([])
  api.health.mockResolvedValue({ status: 'ok' })
})
afterEach(() => vi.useRealTimers())

describe("the worker's own page", () => {
  const show = () => renderWithProviders(<PassportPage />, { auth: signedInAs('worker') })

  it('shows only what the worker ticks, asks to look at it, and then makes a link for seven days', async () => {
    const user = userEvent.setup()
    show()
    // Nothing is chosen for the worker.
    for (const box of await screen.findAllByRole('checkbox')) expect(box).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: 'See how it looks' }))
    expect(screen.getByText('Choose at least one.')).toBeInTheDocument()
    expect(api.previewPassport).not.toHaveBeenCalled()

    await user.click(screen.getByRole('checkbox', { name: 'Kumar family: Cooking and cleaning' }))
    await user.click(screen.getByRole('button', { name: 'See how it looks' }))
    expect(await screen.findByText('Cooking and cleaning')).toBeInTheDocument()
    expect(api.previewPassport).toHaveBeenCalledWith({ job_ids: ['job-1'], sections: [], include_salary: false })
    expect(screen.queryByText('Child care')).not.toBeInTheDocument()
    expect(screen.queryByText('Madhapur, Hyderabad')).not.toBeInTheDocument()
    expect(screen.queryByText(/₹12,000/)).not.toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '7 days' })).toBeChecked()

    api.sharePassport.mockResolvedValue({ ...share, token: TOKEN })
    await user.type(screen.getByLabelText(/who is it for/i), ' Mrs. Rao ')
    await user.click(screen.getByRole('button', { name: 'Make a link' }))
    expect(api.sharePassport).toHaveBeenCalledWith({ job_ids: ['job-1'], sections: [], include_salary: false, days: 7, shared_with: 'Mrs. Rao' })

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
    expect(screen.getByRole('button', { name: 'See how it looks' })).toBeInTheDocument()
  })

  it('never calls work confirmed that only the worker wrote down, and goes back to change the choice', async () => {
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('checkbox', { name: 'Rao family: Child care' }))
    await user.click(screen.getByRole('checkbox', { name: /also show my salary/i }))
    await user.click(screen.getByRole('button', { name: 'See how it looks' }))
    expect(await screen.findByText('Entered by the worker · Nobody else has confirmed this.')).toBeInTheDocument()
    expect(screen.queryByText('Confirmed by both')).not.toBeInTheDocument()
    expect(screen.getByText('Salary: ₹12,000 a month')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Change something' }))
    expect(screen.getByRole('checkbox', { name: 'Rao family: Child care' })).toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: 'My area' }))
    await user.click(screen.getByRole('button', { name: 'See how it looks' }))
    expect(await screen.findByText('Madhapur, Hyderabad')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: '1 day' }))
    api.sharePassport.mockResolvedValue({ ...share, includes_salary: true, token: TOKEN })
    await user.click(screen.getByRole('button', { name: 'Make a link' }))
    expect(api.sharePassport).toHaveBeenCalledWith({ job_ids: ['job-2'], sections: ['location'], include_salary: true, days: 1, shared_with: null })
  })

  it('lists the links and stops one', async () => {
    const user = userEvent.setup()
    api.passportShares.mockResolvedValue([share, { ...share, id: 'share-2', shared_with: null, includes_salary: true, works: false, revoked_at: '2026-12-12T06:00:00Z' }])
    show()
    const row = (await screen.findByText('For Mrs. Rao')).closest('li')!
    expect(within(row).getByText('Works until 17 Dec 2026.')).toBeInTheDocument()
    expect(within(row).getByText('Jobs shown: 1 · Confirmed work days')).toBeInTheDocument()
    expect(within(row).getByText(/times opened: 2.*11 dec 2026/i)).toBeInTheDocument()
    const old = screen.getByText('Link from 10 Dec 2026').closest('li')!
    expect(within(old).getByText('You stopped it on 12 Dec 2026.')).toBeInTheDocument()
    expect(within(old).getByText('Shows your salary.')).toBeInTheDocument()
    expect(within(old).queryByRole('button')).not.toBeInTheDocument()

    api.stopPassportShare.mockResolvedValue(undefined)
    api.passportShares.mockResolvedValue([{ ...share, works: false }])
    await user.click(within(row).getByRole('button', { name: 'Stop this link' }))
    await user.click(within(row).getByRole('button', { name: 'Stop this link' }))
    expect(api.stopPassportShare).toHaveBeenCalledWith('share-1')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop this link' })).not.toBeInTheDocument())
  })

  it('does not call a link ready after it was stopped', async () => {
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('checkbox', { name: 'Kumar family: Cooking and cleaning' }))
    await user.click(screen.getByRole('button', { name: 'See how it looks' }))
    api.sharePassport.mockResolvedValue({ ...share, token: TOKEN })
    api.passportShares.mockResolvedValue([share])
    await user.click(await screen.findByRole('button', { name: 'Make a link' }))
    expect(await screen.findByText('Your link is ready')).toBeInTheDocument()

    api.stopPassportShare.mockResolvedValue(undefined)
    api.passportShares.mockResolvedValue([{ ...share, works: false, revoked_at: '2026-12-12T06:00:00Z' }])
    await user.click(await screen.findByRole('button', { name: 'Stop this link' }))
    await user.click(within(screen.getByRole('group', { name: 'Stop this link' })).getByRole('button', { name: 'Stop this link' }))
    expect(await screen.findByText('You stopped it on 12 Dec 2026.')).toBeInTheDocument()
    expect(screen.queryByText('Your link is ready')).not.toBeInTheDocument()
    expect(screen.queryByText(`${window.location.origin}/passport/${TOKEN}`)).not.toBeInTheDocument()
  })

  it('offers no link while there is no work to show', async () => {
    api.passport.mockResolvedValue({ ...passport, jobs: [], months_of_work: 0 })
    show()
    expect(await screen.findByText('No work to show yet')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'See how it looks' })).not.toBeInTheDocument()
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
