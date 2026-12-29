/** Closing an account, "Your numbers", the legal pages, the choice of the worker about privacy, and the demo. */
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CloseAccountPage } from '@/account/CloseAccountPage'
import { DeleteAccountPage } from '@/account/DeleteAccountPage'
import { NumbersPage } from '@/account/NumbersPage'
import { PrivacyCard } from '@/account/PrivacyCard'
import { LEGAL_VERSION, LegalPage } from '@/legal/LegalPage'
import { DemoStartPage } from '@/pages/DemoStartPage'
import { ApiError } from '@/services/apiClient'
import { workerDashboard } from '@/test/fixtures'
import { authState, renderWithProviders, signedInAs } from '@/test/render'
import type { AccountClosing } from '@/types/api'

const api = vi.hoisted(() => ({
  accountClosing: vi.fn(),
  closeAccount: vi.fn(),
  keepAccount: vi.fn(),
  numbers: vi.fn(),
  updateWorkerProfile: vi.fn(),
  demoPeople: vi.fn(),
  health: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

beforeEach(() => {
  vi.resetAllMocks()
  api.health.mockResolvedValue({ status: 'ok' })
})

describe('the public page about deleting an account', () => {
  it('explains it without a login and leads to the login of each kind of account', () => {
    renderWithProviders(<DeleteAccountPage />, { auth: authState({ status: 'signed-out' }) })
    expect(screen.getByRole('heading', { level: 1, name: 'Delete your BenefitShare account' })).toBeInTheDocument()
    expect(screen.getByText('What we delete')).toBeInTheDocument()
    expect(screen.getByText('What we keep')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /I work in homes/ })).toHaveAttribute('href', '/worker/close-account')
    expect(screen.getByRole('link', { name: /Someone works in my home/ })).toHaveAttribute('href', '/employer/close-account')
  })
})

describe('closing an account', () => {
  const nothing: AccountClosing = {
    status: 'none',
    requested_at: null,
    scheduled_for: null,
    delayed: false,
    blocked: null,
    active_jobs: 0,
    running_placements: 0,
    money_open: '0.00',
  }
  const pending: AccountClosing = { ...nothing, status: 'pending', requested_at: '2026-12-15T06:00:00Z', scheduled_for: '2026-12-22T06:00:00Z' }

  it('explains first, needs a yes, and can be taken back', async () => {
    const user = userEvent.setup()
    const auth = signedInAs('worker')
    api.accountClosing.mockResolvedValue({ ...nothing, active_jobs: 1, money_open: '4000.00' })
    renderWithProviders(<CloseAccountPage />, { auth })
    expect(await screen.findByRole('heading', { name: 'What we keep' })).toBeInTheDocument()
    expect(screen.getByText(/salary that is still open in the records: ₹4,000/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close my account' }))
    expect(api.closeAccount).not.toHaveBeenCalled()

    await user.click(screen.getByRole('checkbox', { name: /i understand/i }))
    api.accountClosing.mockResolvedValue(pending)
    await user.click(screen.getByRole('button', { name: 'Close my account' }))
    expect(api.closeAccount).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Your account closes on 22 Dec 2026')).toBeInTheDocument()
    expect(auth.refreshProfile).toHaveBeenCalled()

    api.accountClosing.mockResolvedValue(nothing)
    await user.click(screen.getByRole('button', { name: 'Keep my account' }))
    expect(api.keepAccount).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('checkbox', { name: /i understand/i })).toBeInTheDocument()
  })

  it('asks for a fresh login, so that a phone left on a table is not enough', async () => {
    const user = userEvent.setup()
    const auth = signedInAs('employer')
    api.accountClosing.mockResolvedValue(nothing)
    api.closeAccount.mockRejectedValue(new ApiError(403, 'login_again', 'Log in again.'))
    renderWithProviders(<CloseAccountPage />, { auth })
    await user.click(await screen.findByRole('checkbox', { name: /i understand/i }))
    await user.click(screen.getByRole('button', { name: 'Close my account' }))
    await user.click(await screen.findByRole('button', { name: 'Log in again' }))
    expect(auth.signOut).toHaveBeenCalledWith(null)
  })

  it('does not leave a society without an administrator', async () => {
    api.accountClosing.mockResolvedValue({ ...nothing, blocked: 'last_administrator' })
    renderWithProviders(<CloseAccountPage />, { auth: signedInAs('society_admin') })
    expect(await screen.findByText(/you are the only administrator/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Close my account' })).not.toBeInTheDocument()
  })
})

describe('your numbers', () => {
  it('shows only what really happened', async () => {
    api.numbers.mockResolvedValue({
      since: '2026-11-01',
      items: [
        { code: 'homes_worked_for', count: 2 },
        { code: 'days_confirmed', count: 1240 },
        { code: 'passports_shared', count: 0 },
      ],
    })
    renderWithProviders(<NumbersPage />, { auth: signedInAs('worker') })
    expect((await screen.findByText('Homes you worked for')).parentElement).toHaveTextContent('2')
    expect(screen.getByText('Working days confirmed').parentElement).toHaveTextContent('1,240')
    expect(screen.queryByText('Times you shared your passport')).not.toBeInTheDocument()
  })

  it('has no invented figures for a new account', async () => {
    api.numbers.mockResolvedValue({ since: '2026-12-15', items: [{ code: 'homes_worked_for', count: 0 }] })
    renderWithProviders(<NumbersPage />, { auth: signedInAs('worker') })
    expect(await screen.findByText('Nothing to count yet')).toBeInTheDocument()
  })
})

describe('privacy policy and terms', () => {
  it.each(['privacy', 'terms'] as const)('%s: marks what the operator has not filled in, instead of inventing it', async (page) => {
    renderWithProviders(<LegalPage page={page} />)
    expect((await screen.findAllByRole('heading', { level: 2 })).length).toBeGreaterThan(3)
    expect(screen.getByText(/the operator has not filled in all details/i)).toBeInTheDocument()
    expect(document.body.textContent).toContain('[Not filled in yet: name of the organisation that runs BenefitShare]')
    expect(document.body.textContent).not.toMatch(/\{\w+\}/)
  })

  it('exists in Hindi with the same parts', async () => {
    const [{ legal: en }, { legal: hi }] = await Promise.all([import('@/legal/en'), import('@/legal/hi')])
    for (const page of ['privacy', 'terms'] as const) {
      expect(hi[page].map((part) => [part.text?.length, part.points?.length])).toEqual(en[page].map((part) => [part.text?.length, part.points?.length]))
    }
    expect(LEGAL_VERSION).toMatch(/^\d{4}-\d{2}$/)
  })
})

describe('privacy choices of a worker', () => {
  it('saves each choice at once, and only that one', async () => {
    const user = userEvent.setup()
    const worker = workerDashboard.worker!
    api.updateWorkerProfile.mockResolvedValue({ ...worker, share_location: false })
    renderWithProviders(<PrivacyCard worker={worker} />, { auth: signedInAs('worker') })
    const area = screen.getByRole('checkbox', { name: /show my work area/i })
    await user.click(area)
    expect(api.updateWorkerProfile).toHaveBeenCalledWith({ share_location: false })
    await waitFor(() => expect(area).not.toBeChecked())
    expect(screen.getByRole('checkbox', { name: /may invite me/i })).toBeChecked()
  })
})

describe('the demo', () => {
  it('says that everything is made up, and opens a sample person', async () => {
    const user = userEvent.setup()
    const auth = authState()
    api.demoPeople.mockResolvedValue([
      { role: 'worker', name: 'Sunita Pawar' },
      { role: 'employer', name: 'Anil Deshmukh' },
    ])
    renderWithProviders(<DemoStartPage />, { auth })
    expect(screen.getByText(/all people, homes and amounts here are made up/i)).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: /sunita pawar/i }))
    expect(auth.startDemo).toHaveBeenCalledWith('worker')
  })
})
