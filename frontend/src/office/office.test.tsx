/** Office helpers: what the administrator decides, and what the helper sees. */
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'
import { officeHome } from '@/test/fixtures'
import { renderWithProviders, signedInAs } from '@/test/render'
import type { OfficeHelper } from '@/types/api'

const api = vi.hoisted(() => ({
  health: vi.fn(async () => ({ status: 'ok' })),
  unreadCount: vi.fn(async () => ({ unread: 0 })),
  officeHelpers: vi.fn(),
  inviteHelper: vi.fn(),
  answerHelper: vi.fn(),
  changeHelperRights: vi.fn(),
  endHelper: vi.fn(),
  officeHome: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

beforeEach(() => vi.clearAllMocks())

const helper: OfficeHelper = {
  id: 'helper-1',
  name: 'Kiran Rao',
  email: 'kiran@example.com',
  status: 'pending',
  rights: { homes: true, workers: false, report: false },
  invited_at: '2026-12-10T10:00:00Z',
  expires_at: '2026-12-17T10:00:00Z',
  joined_at: '2026-12-11T10:00:00Z',
  decided_at: null,
  note: null,
}

describe('administrator: office helpers', () => {
  const open = () => {
    const user = userEvent.setup()
    renderWithProviders(<AppRoutes />, { route: '/society/helpers', auth: signedInAs('society_admin') })
    return user
  }

  it('approves somebody who joined, with the rights the administrator chooses', async () => {
    api.officeHelpers.mockResolvedValue([helper])
    api.answerHelper.mockResolvedValue([{ ...helper, status: 'active', decided_at: '2026-12-12T10:00:00Z' }])
    const user = open()
    const waiting = within((await screen.findByRole('heading', { name: 'They wait for your answer' })).closest('section')!)
    expect(waiting.getByText('Kiran Rao')).toBeInTheDocument()
    expect(waiting.getByRole('checkbox', { name: /homes/i })).toBeChecked()
    await user.click(waiting.getByRole('checkbox', { name: /reports/i }))
    await user.click(waiting.getByRole('button', { name: 'Yes, approve' }))
    expect(api.answerHelper).toHaveBeenCalledExactlyOnceWith('helper-1', { accept: true, rights: { homes: true, workers: false, report: true }, note: null })
    expect(await screen.findByRole('button', { name: 'End the access' })).toBeInTheDocument()
  })

  it('a no gives no rights', async () => {
    api.officeHelpers.mockResolvedValue([helper])
    api.answerHelper.mockResolvedValue([{ ...helper, status: 'rejected' }])
    const user = open()
    await user.click(await screen.findByRole('button', { name: 'Do not approve' }))
    await user.click(screen.getByRole('button', { name: 'Do not approve' }))
    expect(api.answerHelper).toHaveBeenCalledExactlyOnceWith('helper-1', { accept: false, rights: { homes: false, workers: false, report: false }, note: null })
  })

  it('invites with a link that is shown once', async () => {
    api.officeHelpers.mockResolvedValue([])
    api.inviteHelper.mockResolvedValue({ helper: { ...helper, status: 'invited' }, invitation_url: 'https://app.example.com/register/office?token=abc' })
    const user = open()
    await user.type(await screen.findByLabelText('Name of the helper'), 'Kiran Rao')
    await user.type(screen.getByLabelText('Email'), 'kiran@example.com')
    await user.click(screen.getByRole('checkbox', { name: /workers/i }))
    await user.click(screen.getByRole('button', { name: 'Create a link' }))
    expect(api.inviteHelper).toHaveBeenCalledExactlyOnceWith({ name: 'Kiran Rao', email: 'kiran@example.com', rights: { homes: false, workers: true, report: false } })
    expect(await screen.findByText('https://app.example.com/register/office?token=abc')).toBeInTheDocument()
  })
})

describe('office helper', () => {
  const open = (route = '/office/dashboard') => renderWithProviders(<AppRoutes />, { route, auth: signedInAs('society_helper') })
  const menu = () => within(screen.getAllByRole('navigation', { name: /main menu/i })[0])

  it('sees nothing of the society before the approval', async () => {
    api.officeHome.mockResolvedValue({ ...officeHome, status: 'pending', rights: [], homes: null })
    open()
    expect(await screen.findByText('Waiting for approval')).toBeInTheDocument()
    expect(menu().queryByRole('link', { name: 'Homes' })).not.toBeInTheDocument()
    expect(menu().queryByRole('link', { name: 'Workers' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument()
  })

  it('sees only the parts the administrator allowed', async () => {
    api.officeHome.mockResolvedValue(officeHome)
    open()
    expect(await screen.findByRole('heading', { level: 1, name: 'Green Meadows' })).toBeInTheDocument()
    expect(menu().getByRole('link', { name: 'Homes' })).toHaveAttribute('href', '/office/households')
    expect(menu().queryByRole('link', { name: 'Workers' })).not.toBeInTheDocument()
    expect(screen.queryByText('Office helpers')).not.toBeInTheDocument()
    expect(screen.getByText(/signed in as: office helper/i)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/₹/)
  })
})
