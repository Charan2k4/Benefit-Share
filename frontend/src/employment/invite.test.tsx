/** Household invitations: QR code, WhatsApp link, camera and the /connect page. */
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'
import { HouseholdCodeCard } from '@/dashboards/employer/HouseholdCodeCard'
import { WorkPage } from '@/dashboards/worker/WorkPage'
import { ApiError } from '@/services/apiClient'
import { employer, employerDashboard, household } from '@/test/fixtures'
import { authState, renderWithProviders, signedInAs } from '@/test/render'

const api = vi.hoisted(() => ({
  health: vi.fn(async () => ({ status: 'ok' })),
  unreadCount: vi.fn(async () => ({ unread: 0 })),
  employerDashboard: vi.fn(),
  workerEmployments: vi.fn(async () => []),
  workerRequests: vi.fn(async () => []),
  previewHousehold: vi.fn(),
  newHouseholdCode: vi.fn(),
  stopHouseholdCode: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

beforeEach(() => {
  api.previewHousehold.mockReset().mockResolvedValue(household)
  api.employerDashboard.mockResolvedValue(employerDashboard)
})
afterEach(() => vi.unstubAllGlobals())

const LINK = `${window.location.origin}/connect/ABCD2345`

describe('employer: invite a worker', () => {
  it('offers the QR code, a WhatsApp message and the code, without claiming anything was sent', async () => {
    renderWithProviders(<HouseholdCodeCard employer={employer} />, { auth: signedInAs('employer') })
    expect(await screen.findByRole('img', { name: 'QR code to join your household' })).toBeInTheDocument()
    const share = screen.getByRole('link', { name: 'Send on WhatsApp' })
    const url = new URL(share.getAttribute('href')!)
    expect(url.origin).toBe('https://wa.me')
    expect(url.searchParams.get('text')).toContain(LINK)
    expect(url.searchParams.get('text')).toContain('ABCD2345')
    expect(share).toHaveAttribute('rel', 'noreferrer')
    expect(screen.getByText('WhatsApp opens. You choose who gets the message.')).toBeInTheDocument()
    expect(screen.queryByText(/\bsent\b/i)).not.toBeInTheDocument()
    expect(screen.getByText('ABCD2345')).toBeInTheDocument()
    expect(screen.getByText('Works until 14 Jan 2027.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Stop this Household Code' })).not.toBeInTheDocument()
  })

  it('stops the code after a confirmation, then only offers a new one', async () => {
    const user = userEvent.setup()
    api.stopHouseholdCode.mockResolvedValue({ ...employer, household_code_works: false })
    api.newHouseholdCode.mockResolvedValue({ ...employer, household_code: 'WXYZ6789', household_code_expires_at: null })
    renderWithProviders(<HouseholdCodeCard employer={employer} manage />, { auth: signedInAs('employer') })
    await user.click(screen.getByRole('button', { name: 'Stop this Household Code' }))
    expect(api.stopHouseholdCode).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Stop this Household Code' }))
    expect(await screen.findByText(/does not work any more/i)).toBeInTheDocument()
    expect(screen.queryByText('ABCD2345')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Send on WhatsApp' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Make a new Household Code' }))
    expect(await screen.findByText('WXYZ6789')).toBeInTheDocument()
    expect(screen.getByText('Works until you make a new one.')).toBeInTheDocument()
  })
})

describe('opening an invitation link', () => {
  const open = (auth = authState({ status: 'signed-out' })) => renderWithProviders(<AppRoutes />, { auth, route: '/connect/abcd-2345' })

  it('asks a signed-out visitor to log in, remembers the code and shows nothing about the home', async () => {
    open()
    expect(await screen.findByRole('heading', { name: 'A household invites you' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/login?for=worker')
    expect(JSON.parse(localStorage.getItem('benefitshare.householdCode')!).value).toBe('ABCD2345')
    expect(api.previewHousehold).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toMatch(/kumar/i)
  })

  it('shows a signed-in worker the household at once, without typing', async () => {
    open(signedInAs('worker'))
    expect(await screen.findByText('Is this the right home?')).toBeInTheDocument()
    expect(api.previewHousehold).toHaveBeenCalledExactlyOnceWith('ABCD2345')
    expect(screen.getByText('Kumar family')).toBeInTheDocument()
  })

  it('continues after the login where the invitation started', async () => {
    localStorage.setItem('benefitshare.householdCode', JSON.stringify({ value: 'ABCD2345', at: Date.now() }))
    renderWithProviders(<AppRoutes />, { auth: signedInAs('worker'), route: '/login?for=worker' })
    expect(await screen.findByText('Is this the right home?')).toBeInTheDocument()
    expect(localStorage.getItem('benefitshare.householdCode')).toBeNull()
  })

  it('tells an employer that the invitation is for workers', async () => {
    open(signedInAs('employer'))
    expect(await screen.findByText('This invitation is for a worker. You are logged in as: Employer.')).toBeInTheDocument()
    expect(localStorage.getItem('benefitshare.householdCode')).toBeNull()
  })

  it('explains a broken link and an expired code', async () => {
    const { unmount } = renderWithProviders(<AppRoutes />, { auth: signedInAs('worker'), route: '/connect/ABC' })
    expect(await screen.findByText(/this link is not complete/i)).toBeInTheDocument()
    unmount()
    api.previewHousehold.mockRejectedValue(new ApiError(410, 'household_code_stopped', 'This Household Code does not work any more.'))
    open(signedInAs('worker'))
    expect(await screen.findByText('This Household Code does not work any more.')).toBeInTheDocument()
    expect(screen.getByLabelText('Household Code')).toHaveValue('ABCD2345')
  })
})

describe('worker: scanning with the camera', () => {
  const withCamera = (getUserMedia: () => Promise<MediaStream>) => vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia: vi.fn(getUserMedia) } })
  const openScanner = async () => {
    const user = userEvent.setup()
    renderWithProviders(<WorkPage />, { auth: signedInAs('worker') })
    await user.click(await screen.findByRole('button', { name: 'Scan the QR code' }))
    return user
  }

  it('says what to do when the camera is not allowed, and always lets the worker type the code', async () => {
    withCamera(() => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })))
    const user = await openScanner()
    expect(await screen.findByText(/the camera is not allowed/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Take a photo')).toHaveAttribute('accept', 'image/*')
    await user.click(screen.getByRole('button', { name: 'Type the code instead' }))
    expect(screen.getByLabelText('Household Code')).toBeInTheDocument()
  })

  it('offers a photo when there is no camera', async () => {
    withCamera(() => Promise.reject(Object.assign(new Error('none'), { name: 'NotFoundError' })))
    await openScanner()
    expect(await screen.findByText(/the camera does not work here/i)).toBeInTheDocument()
  })

  it('switches the camera off when the scanner closes', async () => {
    const stop = vi.fn()
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    withCamera(async () => ({ getTracks: () => [{ stop }] }) as unknown as MediaStream)
    const user = await openScanner()
    expect(await screen.findByText('Hold the phone over the QR code.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Type the code instead' }))
    await waitFor(() => expect(stop).toHaveBeenCalled())
  })
})
