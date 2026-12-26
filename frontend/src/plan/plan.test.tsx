/** The money plan and savings of a worker. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MoneyPlanPage } from '@/plan/MoneyPlanPage'
import { SavingsPage } from '@/plan/SavingsPage'
import { ApiError } from '@/services/apiClient'
import { freezeToday, renderWithProviders, signedInAs } from '@/test/render'
import type { MoneyEntry, MoneyPlan, Savings } from '@/types/api'

const api = vi.hoisted(() => ({
  moneyPlan: vi.fn(),
  addMoneyEntry: vi.fn(),
  changeMoneyEntry: vi.fn(),
  deleteMoneyEntry: vi.fn(),
  addGoal: vi.fn(),
  changeGoal: vi.fn(),
  closeGoal: vi.fn(),
  addSavings: vi.fn(),
  deleteSavings: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

beforeEach(() => {
  vi.resetAllMocks()
  window.scrollTo = vi.fn()
  freezeToday()
})
afterEach(() => vi.useRealTimers())

const auth = signedInAs('worker')

const food: MoneyEntry = { id: 'entry-1', kind: 'expense', category: 'food', amount: '2500.00', entry_date: '2026-12-10', note: 'Rice and oil' }
const noSavings: Savings = { total: '0.00', without_goal: '0.00', goals: [], entries: [] }

const plan: MoneyPlan = {
  month: '2026-12',
  income: {
    households: [{ employment_id: 'emp-1', name: 'Kumar family', amount: '9000.00' }],
    help: '0.00',
    other: '1000.00',
    total: '10000.00',
    waiting: '0.00',
    disputed: '0.00',
  },
  expenses: { categories: [{ category: 'food', amount: '2500.00' }], total: '2500.00' },
  left: '7500.00',
  put_aside: '0.00',
  entries: [food],
  trend: ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((month) => ({ month, income: '10000.00', expenses: '2500.00' })),
  savings: noSavings,
  suggestions: [{ code: 'write_expenses', params: {} }],
}

const typeAmount = async (user: ReturnType<typeof userEvent.setup>, amount: string, label = 'How much? (₹)') => {
  const field = screen.getByLabelText(label)
  await user.clear(field)
  await user.type(field, amount)
}
/** The "Save" button of the form that has this field. The closed "Add a goal" has one too: browsers hide it, jsdom does not. */
const saveNextTo = (label: string) => within(screen.getByLabelText(label).closest('form')!).getByRole('button', { name: 'Save' })
const setDate = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

// ---------------------------------------------------------------------------- money plan
describe('the month in one sentence', () => {
  const show = (overrides: Partial<MoneyPlan>) => {
    api.moneyPlan.mockResolvedValue({ ...plan, ...overrides })
    return renderWithProviders(<MoneyPlanPage />, { auth })
  }
  const income = (total: string, disputed = '0.00') => ({ ...plan.income, total, disputed })

  it('says what is left', async () => {
    show({})
    expect(await screen.findByText('You have ₹7,500 left this month.')).toBeInTheDocument()
    expect(screen.getByText(/only you can see this/i)).toBeInTheDocument()
    expect(screen.getByText('Kumar family')).toBeInTheDocument()
    expect(screen.getByText('Other money you wrote down')).toBeInTheDocument()
    expect(screen.getByText(/write down what you spend for one full month/i)).toBeInTheDocument()
  })

  it.each<[string, Partial<MoneyPlan>]>([
    ['₹1,200 more went out than came in.', { left: '-1200.00' }],
    ['As much went out as came in.', { left: '0.00' }],
    ['₹300 was left in November 2026.', { month: '2026-11', left: '300.00' }],
    ['Nothing is written down for December 2026 yet.', { income: income('0.00'), expenses: { categories: [], total: '0.00' }, left: '0.00', entries: [] }],
  ])('%s', async (sentence, overrides) => {
    show(overrides)
    expect(await screen.findByText(sentence)).toBeInTheDocument()
  })

  it('explains why money the worker disputes is missing', async () => {
    show({ income: income('10000.00', '2000.00') })
    expect(await screen.findByText('₹2,000 is not counted, because you said the record is not correct.')).toBeInTheDocument()
  })
})

describe('writing money down', () => {
  const show = async () => {
    api.moneyPlan.mockResolvedValue(plan)
    renderWithProviders(<MoneyPlanPage />, { auth })
    await screen.findByText('You have ₹7,500 left this month.')
  }

  it('needs an amount and what it was for', async () => {
    const user = userEvent.setup()
    await show()
    await user.click(screen.getByRole('button', { name: 'I spent money' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByText('Choose one.')).toBeInTheDocument()
    expect(screen.getByLabelText('How much? (₹)')).toHaveAttribute('aria-invalid', 'true')
    expect(api.addMoneyEntry).not.toHaveBeenCalled()

    api.addMoneyEntry.mockResolvedValue({ ...food, id: 'entry-2' })
    await user.click(screen.getByRole('radio', { name: 'Rent' }))
    await typeAmount(user, '3,500')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.addMoneyEntry).toHaveBeenCalledWith({
      kind: 'expense',
      category: 'rent',
      amount: '3500',
      entry_date: '2026-12-15',
      note: null,
      client_reference: expect.any(String),
    })
    // The page counts again and the form is gone.
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(api.moneyPlan).toHaveBeenCalledTimes(2)
    expect(screen.queryByLabelText('How much? (₹)')).not.toBeInTheDocument()
  })

  it('uses the same reference when saving is tried again', async () => {
    const user = userEvent.setup()
    await show()
    await user.click(screen.getByRole('button', { name: 'I got other money' }))
    await user.click(screen.getByRole('radio', { name: 'From family' }))
    await typeAmount(user, '500')
    api.addMoneyEntry.mockRejectedValueOnce(new ApiError(0, 'network_error', 'No connection.')).mockResolvedValue(food)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('No connection.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Saved.')
    const [first, second] = api.addMoneyEntry.mock.calls.map(([body]) => body)
    expect(second).toEqual(first)
    expect(first).toMatchObject({ kind: 'income', category: 'family', amount: '500' })
  })

  it('changes and deletes an entry', async () => {
    const user = userEvent.setup()
    await show()
    const row = screen.getByText(/rice and oil/i).closest('li')!
    await user.click(within(row).getByRole('button', { name: 'Change' }))
    expect(screen.getByRole('radio', { name: 'Food' })).toBeChecked()
    expect(screen.getByLabelText('How much? (₹)')).toHaveValue('2500')
    api.changeMoneyEntry.mockResolvedValue(food)
    await typeAmount(user, '2600.50')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.changeMoneyEntry).toHaveBeenCalledWith('entry-1', {
      kind: 'expense',
      category: 'food',
      amount: '2600.50',
      entry_date: '2026-12-10',
      note: 'Rice and oil',
    })
    await screen.findByText('Saved.')

    api.deleteMoneyEntry.mockResolvedValue(undefined)
    await user.click(screen.getByRole('button', { name: 'Change' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(api.deleteMoneyEntry).not.toHaveBeenCalled()
    await user.click(within(screen.getByRole('group', { name: 'Delete' })).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(api.deleteMoneyEntry).toHaveBeenCalledWith('entry-1'))
  })
})

describe('other months', () => {
  it('opens a month from the bars, with the last day of that month as the first date', async () => {
    const user = userEvent.setup()
    api.moneyPlan.mockImplementation(async (month: string) => ({ ...plan, month }))
    renderWithProviders(<MoneyPlanPage />, { auth })
    await screen.findByText('You have ₹7,500 left this month.')
    const months = screen.getByRole('heading', { name: 'Six months' }).closest('section')!
    expect(within(months).getAllByRole('button')).toHaveLength(6)
    expect(within(months).getByRole('button', { name: /dec/i })).toHaveAttribute('aria-current', 'true')

    await user.click(within(months).getByRole('button', { name: /nov/i }))
    expect(await screen.findByText('₹7,500 was left in November 2026.')).toBeInTheDocument()
    expect(api.moneyPlan).toHaveBeenLastCalledWith('2026-11')
    await user.click(screen.getByRole('button', { name: 'I spent money' }))
    expect(screen.getByLabelText('On which day?')).toHaveValue('2026-11-30')
  })

  it('offers nothing to write down for a month that has not begun', async () => {
    const user = userEvent.setup()
    api.moneyPlan.mockImplementation(async (month: string) => ({ ...plan, month }))
    renderWithProviders(<MoneyPlanPage />, { auth })
    await screen.findByText('You have ₹7,500 left this month.')
    await user.click(screen.getByRole('button', { name: /next month/i }))
    await screen.findByText('₹7,500 was left in January 2027.')
    expect(screen.queryByRole('button', { name: 'I spent money' })).not.toBeInTheDocument()
  })
})

// ---------------------------------------------------------------------------- savings
describe('savings', () => {
  const fees = { id: 'goal-1', name: 'School fees', target_amount: '10000.00', target_date: '2027-06-01', saved: '4000.00', reached: false }
  const saved: Savings = {
    total: '4500.00',
    without_goal: '500.00',
    goals: [fees, { ...fees, id: 'goal-2', name: 'Phone', target_date: null, saved: '0.00' }],
    entries: [
      { id: 's-1', goal_id: 'goal-1', amount: '4000.00', entry_date: '2026-12-05', created_at: '2026-12-05T10:00:00Z' },
      { id: 's-2', goal_id: null, amount: '-200.00', entry_date: '2026-12-04', created_at: '2026-12-04T10:00:00Z' },
    ],
  }
  const show = async (savings: Savings = saved, suggestions: MoneyPlan['suggestions'] = []) => {
    api.moneyPlan.mockResolvedValue({ ...plan, savings, suggestions })
    renderWithProviders(<SavingsPage />, { auth })
    await screen.findByRole('heading', { level: 1, name: 'My savings' })
  }

  it('starts with the total and the goals', async () => {
    await show(saved, [
      { code: 'left_each_month', params: { amount: '3000.00' } },
      { code: 'goal_each_month', params: { goal: 'School fees', amount: '1000.00', target_date: '2027-06-01' } },
    ])
    expect(screen.getByText('You have put aside ₹4,500.')).toBeInTheDocument()
    expect(screen.getByText(/this is only your own list/i)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '₹4,000 of ₹10,000' })).toBeInTheDocument()
    expect(screen.getByText('Until 1 Jun 2027')).toBeInTheDocument()
    // Only the hints about saving belong here.
    expect(screen.getByText('For “School fees”, put aside about ₹1,000 each month until 1 Jun 2027.')).toBeInTheDocument()
    expect(screen.queryByText(/is left each month/i)).not.toBeInTheDocument()
  })

  it('puts money aside for a goal', async () => {
    const user = userEvent.setup()
    await show()
    await user.click(screen.getByRole('button', { name: 'Put money aside' }))
    await typeAmount(user, '1000')
    await user.selectOptions(screen.getByLabelText('For what?'), 'School fees')
    api.addSavings.mockResolvedValue(undefined)
    await user.click(saveNextTo('For what?'))
    expect(api.addSavings).toHaveBeenCalledWith({
      direction: 'put_in',
      amount: '1000',
      entry_date: '2026-12-15',
      goal_id: 'goal-1',
      client_reference: expect.any(String),
    })
    await waitFor(() => expect(api.moneyPlan).toHaveBeenCalledTimes(2))
  })

  it('takes money only from where there is some, and explains what the server refuses', async () => {
    const user = userEvent.setup()
    await show()
    await user.click(screen.getByRole('button', { name: 'Take money out' }))
    const from = screen.getByLabelText('From where?')
    expect(within(from).getAllByRole('option').map((option) => option.textContent)).toEqual(['Without a goal (₹500)', 'School fees (₹4,000)'])
    await typeAmount(user, '9000')
    api.addSavings.mockRejectedValue(new ApiError(409, 'more_than_saved', 'You have not saved that much.'))
    await user.click(saveNextTo('From where?'))
    expect(await screen.findByText('You have not saved that much.')).toBeInTheDocument()
  })

  it('cannot take money out when nothing is saved', async () => {
    await show(noSavings)
    expect(screen.getByText(/you have not put anything aside yet/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Take money out' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Last changes' })).not.toBeInTheDocument()
  })

  it('adds a goal', async () => {
    const user = userEvent.setup()
    await show(noSavings)
    await user.click(screen.getByText('Add a goal'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByText('Enter 2 to 60 letters.')).toBeInTheDocument()
    expect(api.addGoal).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText('What do you save for?'), ' Cycle ')
    await typeAmount(user, '6,000', 'How much do you need? (₹)')
    setDate(/until when/i, '2027-03-01')
    api.addGoal.mockResolvedValue(undefined)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.addGoal).toHaveBeenCalledWith({ name: 'Cycle', target_amount: '6000', target_date: '2027-03-01' })
  })

  it('changes and closes a goal', async () => {
    const user = userEvent.setup()
    await show()
    const goal = screen.getByRole('img', { name: '₹4,000 of ₹10,000' }).closest('li')!
    await user.click(within(goal).getByRole('button', { name: 'Change' }))
    api.changeGoal.mockResolvedValue(undefined)
    const target = within(goal).getByLabelText('How much do you need? (₹)')
    await user.clear(target)
    await user.type(target, '12000')
    await user.click(within(goal).getByRole('button', { name: 'Save' }))
    expect(api.changeGoal).toHaveBeenCalledWith('goal-1', { name: 'School fees', target_amount: '12000', target_date: '2027-06-01' })
    await waitFor(() => expect(api.moneyPlan).toHaveBeenCalledTimes(2))

    api.closeGoal.mockResolvedValue(undefined)
    const again = screen.getByRole('img', { name: '₹4,000 of ₹10,000' }).closest('li')!
    await user.click(await within(again).findByRole('button', { name: 'Close this goal' }))
    expect(within(again).getByText('The money stays in your list, without a goal.')).toBeInTheDocument()
    await user.click(within(again).getByRole('button', { name: 'Close this goal' }))
    expect(api.closeGoal).toHaveBeenCalledWith('goal-1')
  })

  it('removes a mistake', async () => {
    const user = userEvent.setup()
    await show()
    const row = screen.getByText('5 Dec 2026 · School fees').closest('li')!
    api.deleteSavings.mockRejectedValueOnce(new ApiError(409, 'savings_already_used', 'You already took this money out.')).mockResolvedValue(undefined)
    await user.click(within(row).getByRole('button', { name: 'This was a mistake' }))
    await user.click(within(row).getByRole('button', { name: 'This was a mistake' }))
    expect(await within(row).findByText('You already took this money out.')).toBeInTheDocument()
    await user.click(within(row).getByRole('button', { name: 'This was a mistake' }))
    expect(api.deleteSavings).toHaveBeenLastCalledWith('s-1')
    await waitFor(() => expect(api.moneyPlan).toHaveBeenCalledTimes(2))
  })
})
