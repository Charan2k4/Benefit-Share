/** Help with money: the worker asks, households promise and give, the worker checks. */
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MoneyHelpPage } from '@/assistance/MoneyHelpPage'
import { RequestsPage } from '@/dashboards/employer/RequestsPage'
import { ApiError } from '@/services/apiClient'
import { employmentSummary, partyEmployer } from '@/test/fixtures'
import { freezeToday, renderWithProviders, signedInAs } from '@/test/render'
import type { AidRequest, AskedHousehold, Contribution, SharedAid } from '@/types/api'

const api = vi.hoisted(() => ({
  moneyHelp: vi.fn(),
  workerEmployments: vi.fn(),
  askForMoney: vi.fn(),
  changeDraft: vi.fn(),
  sendDraft: vi.fn(),
  deleteDraft: vi.fn(),
  replyToContribution: vi.fn(),
  askAnotherHome: vi.fn(),
  stopAskingHome: vi.fn(),
  closeMoneyHelp: vi.fn(),
  checkContribution: vi.fn(),
  sharedMoneyHelp: vi.fn(),
  mySociety: vi.fn(async () => ({ society: null, status: null, place: null, unit: null, workers: [] })),
  promiseMoney: vi.fn(),
  declineMoneyHelp: vi.fn(),
  recordContribution: vi.fn(),
  voidContribution: vi.fn(),
  employerRequests: vi.fn(async () => []),
  employerProfile: vi.fn(async () => ({ employer: { id: 'employer-id', household_name: 'Kumar family', household_code: 'ABCD2345', household_code_expires_at: null } })),
  employerLeave: vi.fn(async () => []),
  waitingAttendance: vi.fn(async () => []),
}))
vi.mock('@/services/api', () => ({ api }))

const contribution: Contribution = {
  id: 'money-1',
  amount: '1000.00',
  given_on: '2026-12-10',
  payment_method: 'upi',
  note: 'For the medicine',
  worker_status: 'pending',
  worker_note: null,
  worker_amount: null,
  employer_reply: null,
  voided_at: null,
  void_reason: null,
  created_at: '2026-12-10T10:00:00Z',
}

const kumar: AskedHousehold = {
  id: 'part-1',
  employer_id: 'employer-id',
  name: 'Kumar family',
  removed: false,
  declined: false,
  offered: false,
  promised: '0.00',
  promise_note: null,
  given: '0.00',
  received: '0.00',
  contributions: [],
  files: [],
}

const request: AidRequest = {
  id: 'aid-1',
  state: 'shared',
  kind: 'gift',
  purpose: 'health',
  amount: '4000.00',
  repay_plan: null,
  message: 'My son needs an operation.',
  needed_by: '2027-01-10',
  open: true,
  created_at: '2026-12-08T10:00:00Z',
  shared_at: '2026-12-08T10:00:00Z',
  closed_at: null,
  given: '0.00',
  received: '0.00',
  promised: '0.00',
  still_needed: '4000.00',
  households: [kumar],
  draft_homes: [],
}
const draft: AidRequest = { ...request, id: 'aid-9', state: 'draft', open: false, shared_at: null, households: [], draft_homes: ['emp-2'] }

const secondJob = { ...employmentSummary, id: 'emp-2', employer: { ...partyEmployer, id: 'employer-2', household_name: 'Shah family', full_name: 'Anita Shah' } }
const endedJob = { ...employmentSummary, id: 'emp-3', status: 'ended', employer: { ...partyEmployer, id: 'employer-3', household_name: 'Old home' } }

beforeEach(() => {
  vi.clearAllMocks()
  freezeToday()
  window.scrollTo = vi.fn()
})
afterEach(() => vi.useRealTimers())

describe('worker: ask for help with money', () => {
  const open = (requests: AidRequest[], jobs: unknown[] = [employmentSummary, secondJob, endedJob], route = '/worker/help/money-help') => {
    api.moneyHelp.mockResolvedValue(requests)
    api.workerEmployments.mockResolvedValue(jobs)
    return renderWithProviders(<MoneyHelpPage />, { auth: signedInAs('worker'), route })
  }

  it('shares the request only with the homes the worker chose, after one look at it', async () => {
    const user = userEvent.setup()
    open([])
    await user.click(await screen.findByRole('button', { name: 'Ask for help' }))
    // Only homes where the worker works now can be asked, and none is chosen in advance.
    const homes = within(screen.getByRole('group', { name: 'Which homes may see this?' })).getAllByRole('checkbox')
    expect(homes).toHaveLength(2)
    expect(homes.every((home) => !(home as HTMLInputElement).checked)).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('Choose one.')).toBeInTheDocument()
    expect(screen.getByText('Enter an amount above 0.')).toBeInTheDocument()
    expect(screen.getByText('Choose at least one home.')).toBeInTheDocument()
    expect(api.askForMoney).not.toHaveBeenCalled()

    await user.click(screen.getByRole('radio', { name: 'Doctor, medicine' }))
    await user.type(screen.getByLabelText('How much do you need? (₹)'), '4,000')
    await user.click(screen.getByRole('checkbox', { name: 'Shah family' }))
    await user.type(screen.getByLabelText(/Do you want to say more\?/), 'My son needs an operation.')
    await user.click(screen.getByRole('button', { name: 'Next' }))

    // What the homes will read, and which ones. Nothing is sent yet.
    expect(screen.getByRole('heading', { name: 'Please check before you share' })).toBeInTheDocument()
    expect(screen.getByText('Doctor, medicine: ₹4,000')).toBeInTheDocument()
    expect(screen.getByText('My son needs an operation.')).toBeInTheDocument()
    expect(screen.getByText('Shah family')).toBeInTheDocument()
    expect(screen.queryByText('Kumar family')).not.toBeInTheDocument()
    expect(api.askForMoney).not.toHaveBeenCalled()

    api.askForMoney.mockResolvedValue(request)
    await user.click(screen.getByRole('button', { name: 'Share it now' }))
    expect(await screen.findByText('Sent. We tell you when a home answers.')).toBeInTheDocument()
    expect(api.askForMoney).toHaveBeenCalledExactlyOnceWith({
      kind: 'gift',
      purpose: 'health',
      amount: '4000',
      repay_plan: null,
      message: 'My son needs an operation.',
      needed_by: null,
      employment_ids: ['emp-2'],
      draft: false,
      client_reference: expect.stringMatching(/^[0-9a-f-]{36}$/),
    })
  })

  it('asks for a loan with a plan, and for help that is not money without an amount', async () => {
    const user = userEvent.setup()
    open([], [employmentSummary])
    await user.click(await screen.findByRole('button', { name: 'Ask for help' }))
    await user.click(screen.getByRole('radio', { name: 'Rent' }))
    await user.click(screen.getByRole('radio', { name: 'Money that I pay back' }))
    await user.type(screen.getByLabelText('How much do you need? (₹)'), '2000')
    await user.type(screen.getByLabelText(/How do you want to pay it back\?/), '₹500 every month')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('A loan. It should be paid back.')).toBeInTheDocument()
    expect(screen.getByText('Paying back: ₹500 every month')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /change/i }))
    await user.click(screen.getByRole('radio', { name: 'Something else, not money' }))
    expect(screen.queryByLabelText('How much do you need? (₹)')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('Write what you need.')).toBeInTheDocument()
    await user.type(screen.getByLabelText(/What do you need\?/), 'A bed for my son')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    api.askForMoney.mockResolvedValue({ ...request, kind: 'other', amount: null })
    await user.click(screen.getByRole('button', { name: 'Share it now' }))
    expect(api.askForMoney).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'other', amount: null, repay_plan: null, message: 'A bed for my son' }))
  })

  it('keeps a draft that nobody sees, and shares it later', async () => {
    const user = userEvent.setup()
    open([])
    await user.click(await screen.findByRole('button', { name: 'Ask for help' }))
    await user.click(screen.getByRole('radio', { name: 'School' }))
    api.askForMoney.mockResolvedValue(draft)
    api.moneyHelp.mockResolvedValue([draft])
    await user.click(screen.getByRole('button', { name: 'Save for later' }))
    expect(api.askForMoney).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ purpose: 'school', amount: null, employment_ids: [], draft: true }))
    expect(await screen.findByText('Saved. Nobody has seen it yet.')).toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: 'Go on writing' }))
    expect(screen.getByLabelText('How much do you need? (₹)')).toHaveValue('4000')
    expect(screen.getByRole('checkbox', { name: 'Shah family' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    api.changeDraft.mockResolvedValue(draft)
    api.sendDraft.mockResolvedValue(request)
    await user.click(screen.getByRole('button', { name: 'Share it now' }))
    expect(api.changeDraft).toHaveBeenCalledExactlyOnceWith('aid-9', expect.objectContaining({ amount: '4000', employment_ids: ['emp-2'] }))
    expect(api.sendDraft).toHaveBeenCalledExactlyOnceWith('aid-9')
  })

  it('sends the same reference again when the first try failed', async () => {
    const user = userEvent.setup()
    open([], [employmentSummary])
    await user.click(await screen.findByRole('button', { name: 'Ask for help' }))
    // With only one home it is chosen already.
    expect(screen.getByRole('checkbox', { name: 'Kumar family' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'Rent' }))
    await user.type(screen.getByLabelText('How much do you need? (₹)'), '900')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    api.askForMoney.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Cannot reach the server.')).mockResolvedValueOnce(request)
    await user.click(screen.getByRole('button', { name: 'Share it now' }))
    expect(await screen.findByText('Cannot reach the server.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Share it now' }))
    await screen.findByText('Sent. We tell you when a home answers.')
    const [first, second] = api.askForMoney.mock.calls.map(([body]) => body.client_reference)
    expect(first).toBe(second)
  })

  it('opens the form for the cost of a scheme when the worker comes from there', async () => {
    open([], [employmentSummary], '/worker/help/money-help?for=insurance')
    expect(await screen.findByRole('radio', { name: 'Insurance' })).toBeChecked()
  })

  it('explains why nobody can be asked yet', async () => {
    open([], [endedJob])
    expect(await screen.findByText('You have not joined a household yet')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ask for help' })).not.toBeInTheDocument()
  })

  it('shows what each home answered and what is still missing', async () => {
    open([
      {
        ...request,
        state: 'partly',
        given: '1000.00',
        received: '1000.00',
        promised: '500.00',
        still_needed: '2500.00',
        households: [
          { ...kumar, offered: true, given: '1000.00', received: '1000.00', promised: '500.00', promise_note: 'Get well soon', contributions: [{ ...contribution, worker_status: 'acknowledged' }] },
          { ...kumar, id: 'part-2', employer_id: 'employer-2', name: 'Shah family', declined: true },
        ],
      },
    ])
    expect(await screen.findByText('You got ₹1,000 so far. ₹500 is promised. ₹2,500 is still missing.')).toBeInTheDocument()
    expect(screen.getByText('Gave you ₹1,000.')).toBeInTheDocument()
    expect(screen.getByText('Wants to give you ₹500 more.')).toBeInTheDocument()
    expect(screen.getByText('Get well soon')).toBeInTheDocument()
    expect(screen.getByText('Cannot help this time.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ask another home' })).not.toBeInTheDocument()
  })

  it('lets the worker confirm money, or say that it did not arrive', async () => {
    const user = userEvent.setup()
    open([{ ...request, given: '1000.00', still_needed: '3000.00', households: [{ ...kumar, given: '1000.00', contributions: [contribution] }] }])
    // What a home wrote down is not counted as received before the worker says so.
    expect(await screen.findByText(/^Homes wrote down ₹1,000 more\. Please check it below\./)).toBeInTheDocument()
    api.checkContribution.mockResolvedValue({ ...contribution, worker_status: 'acknowledged' })
    await user.click(screen.getByRole('button', { name: /^Yes/ }))
    expect(api.checkContribution).toHaveBeenCalledExactlyOnceWith('money-1', { response: 'acknowledged', note: null, received_amount: null })
    expect(api.moneyHelp).toHaveBeenCalledTimes(2)
  })

  it('asks another home, stops asking one and closes the request', async () => {
    const user = userEvent.setup()
    open([request])
    await user.click(await screen.findByRole('button', { name: 'Ask another home' }))
    api.askAnotherHome.mockResolvedValue(request)
    await user.click(screen.getByRole('button', { name: 'Shah family' }))
    expect(api.askAnotherHome).toHaveBeenCalledExactlyOnceWith('aid-1', 'emp-2')

    await user.click(await screen.findByRole('button', { name: 'Stop asking this home' }))
    expect(api.stopAskingHome).not.toHaveBeenCalled()
    api.stopAskingHome.mockResolvedValue(request)
    await user.click(screen.getByRole('button', { name: 'Stop asking this home' }))
    expect(api.stopAskingHome).toHaveBeenCalledExactlyOnceWith('aid-1', 'part-1')

    await user.click(await screen.findByRole('button', { name: 'Close this request' }))
    api.closeMoneyHelp.mockResolvedValue({ ...request, open: false })
    await user.click(screen.getByRole('button', { name: 'Close this request' }))
    expect(api.closeMoneyHelp).toHaveBeenCalledExactlyOnceWith('aid-1')
  })

  it('opens older requests by itself while money there still has to be checked', async () => {
    const closed: AidRequest = { ...request, id: 'aid-0', state: 'closed', open: false, given: '1000.00', households: [{ ...kumar, given: '1000.00', contributions: [contribution] }] }
    const { container, unmount } = open([closed])
    await screen.findByText('Older requests')
    expect(container.querySelector('details')).toHaveAttribute('open')
    unmount()
    const { container: calm } = open([{ ...closed, households: [{ ...kumar, contributions: [{ ...contribution, worker_status: 'acknowledged' }] }] }])
    await screen.findByText('Older requests')
    expect(calm.querySelector('details')).not.toHaveAttribute('open')
  })
})

describe('household: a worker asks for help', () => {
  const aid: SharedAid = {
    id: 'part-1',
    worker_name: 'Lakshmi Devi',
    kind: 'gift',
    purpose: 'health',
    amount: '4000.00',
    repay_plan: null,
    message: 'My son needs an operation.',
    needed_by: null,
    open: true,
    created_at: '2026-12-08T10:00:00Z',
    still_needed: '2500.00',
    declined: false,
    offered: false,
    promised: '0.00',
    promise_note: null,
    given: '0.00',
    received: '0.00',
    contributions: [],
    files: [],
  }
  const open = (...requests: SharedAid[]) => {
    api.sharedMoneyHelp.mockResolvedValue(requests)
    return renderWithProviders(<RequestsPage />, { auth: signedInAs('employer') })
  }

  it('says that helping is voluntary and apart from the salary', async () => {
    open(aid)
    expect(await screen.findByText('Lakshmi Devi asks for help')).toBeInTheDocument()
    expect(screen.getByText('Helping is your choice. It is not part of the salary, and nothing is taken from the salary.')).toBeInTheDocument()
    expect(screen.getByText('₹2,500 is still needed.')).toBeInTheDocument()
    // Something waits for an answer, so the page does not say that all is done.
    expect(screen.queryByText('No new requests')).not.toBeInTheDocument()
  })

  it('promises an amount, but not more than is needed', async () => {
    const user = userEvent.setup()
    open(aid)
    await user.click(await screen.findByRole('button', { name: 'I want to help' }))
    const amount = screen.getByLabelText('How much do you want to give? (₹)')
    await user.type(amount, '3000')
    await user.click(screen.getByRole('button', { name: 'Tell Lakshmi' }))
    expect(amount).toBeInvalid()
    expect(api.promiseMoney).not.toHaveBeenCalled()
    await user.clear(amount)
    await user.type(amount, '1500')
    await user.type(screen.getByLabelText(/A few words for Lakshmi/), 'Get well soon')
    api.promiseMoney.mockResolvedValue({ ...aid, promised: '1500.00' })
    await user.click(screen.getByRole('button', { name: 'Tell Lakshmi' }))
    expect(api.promiseMoney).toHaveBeenCalledExactlyOnceWith('part-1', { amount: '1500', note: 'Get well soon' })
    expect(api.sharedMoneyHelp).toHaveBeenCalledTimes(2)
  })

  it('writes down money that was given, starting with what was promised', async () => {
    const user = userEvent.setup()
    open({ ...aid, offered: true, promised: '1500.00' })
    expect(await screen.findByText('You want to give ₹1,500.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'I gave money' }))
    expect(screen.getByLabelText('How much did you give? (₹)')).toHaveValue('1500')
    await user.selectOptions(screen.getByLabelText('How did you give it?'), 'upi')
    api.recordContribution.mockResolvedValue(aid)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.recordContribution).toHaveBeenCalledExactlyOnceWith('part-1', {
      amount: '1500',
      given_on: '2026-12-15',
      payment_method: 'upi',
      note: null,
      client_reference: expect.any(String),
    })
  })

  it('says how it can help when the worker does not ask for money', async () => {
    const user = userEvent.setup()
    open({ ...aid, kind: 'other', amount: null, still_needed: null, message: 'A bed for my son' })
    await user.click(await screen.findByRole('button', { name: 'I want to help' }))
    expect(screen.queryByRole('button', { name: 'I gave money' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tell Lakshmi' }))
    expect(api.promiseMoney).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText('How do you want to help?'), 'We have a bed')
    api.promiseMoney.mockResolvedValue(aid)
    await user.click(screen.getByRole('button', { name: 'Tell Lakshmi' }))
    expect(api.promiseMoney).toHaveBeenCalledExactlyOnceWith('part-1', { amount: null, note: 'We have a bed' })
  })

  it('can say no, and cancel a wrong record with a reason', async () => {
    const user = userEvent.setup()
    open({ ...aid, given: '1000.00', contributions: [contribution] })
    await user.click(await screen.findByRole('button', { name: 'Not this time' }))
    expect(screen.getByText(/Lakshmi will see that you cannot help this time/)).toBeInTheDocument()
    api.declineMoneyHelp.mockResolvedValue({ ...aid, declined: true })
    await user.click(screen.getByRole('button', { name: 'Not this time' }))
    expect(api.declineMoneyHelp).toHaveBeenCalledExactlyOnceWith('part-1')

    await user.click(await screen.findByRole('button', { name: 'Cancel this record' }))
    const form = screen.getByLabelText(/Why/).closest('form')!
    await user.type(within(form).getByRole('textbox'), 'Wrong amount')
    api.voidContribution.mockResolvedValue(aid)
    await user.click(within(form).getByRole('button', { name: 'Cancel this record' }))
    expect(api.voidContribution).toHaveBeenCalledExactlyOnceWith('money-1', 'Wrong amount')
  })

  it('keeps closed requests, and money can still be written down there', async () => {
    open({ ...aid, open: false, message: null, given: '1000.00', contributions: [{ ...contribution, worker_status: 'acknowledged' }] })
    expect(await screen.findByText('Earlier help')).toBeInTheDocument()
    expect(screen.getByText('This request is closed.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'I gave money' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'I want to help' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Not this time' })).not.toBeInTheDocument()
    expect(screen.getByText('No new requests')).toBeInTheDocument()
  })
})
