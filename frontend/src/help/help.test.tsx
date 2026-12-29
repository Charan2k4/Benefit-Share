/** Government schemes, the short questions and the list of papers. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PapersPage } from '@/help/PapersPage'
import { QuestionsPage } from '@/help/QuestionsPage'
import { SchemePage } from '@/help/SchemePage'
import { SchemesPage } from '@/help/SchemesPage'
import { ApiError } from '@/services/apiClient'
import { freezeToday, renderWithProviders, signedInAs } from '@/test/render'
import type { Answers, Eligibility, Paper, SchemeDetail, SchemeSummary } from '@/types/api'

const api = vi.hoisted(() => ({
  schemes: vi.fn(),
  scheme: vi.fn(),
  eligibility: vi.fn(),
  saveAnswers: vi.fn(),
  deleteAnswers: vi.fn(),
  saveApplication: vi.fn(),
  deleteApplication: vi.fn(),
  papers: vi.fn(),
  savePaper: vi.fn(),
  removePaper: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

beforeEach(() => {
  vi.resetAllMocks()
  freezeToday()
  sessionStorage.clear()
  localStorage.clear()
})
afterEach(() => vi.useRealTimers())

const summary = (slug: string, name: string, overrides: Partial<SchemeSummary> = {}): SchemeSummary => ({
  slug,
  category: 'pension',
  group: 'pension',
  name,
  official_name: `${name} (official)`,
  purpose: `What ${name} is for`,
  match: null,
  reason: null,
  application: null,
  last_verified_on: '2026-12-24',
  needs_check: false,
  ...overrides,
})

const pension: SchemeDetail = {
  ...summary('pension', 'Pension'),
  id: 'scheme-1',
  language: 'en',
  benefits: ['₹3,000 a month from the age of 60'],
  conditions: [
    { text: 'You are 18 to 40 years old', fits: true },
    { text: 'You do not pay income tax', fits: null },
    { text: 'You earn up to ₹15,000 a month', fits: false },
  ],
  documents: [
    { text: 'Aadhaar card', kind: 'aadhaar', have: false },
    { text: 'Bank passbook', kind: 'bank_passbook', have: false },
    { text: 'Voter ID, PAN card or ration card', kind: null, have: false },
  ],
  steps: ['Go to a service centre.', 'Pay the first amount.'],
  notes: ['You can stop at any time.'],
  check_note: null,
  phones: ['1800-267-6888'],
  apply_at: 'both',
  official_url: 'https://labour.gov.in/pension',
  apply_url: 'https://maandhan.in/apply',
  sources: ['https://labour.gov.in/pension'],
}

const auth = signedInAs('worker')

const unanswered = Object.fromEntries(
  [
    'age',
    'gender',
    'monthly_income',
    'family_income',
    'high_earner',
    'pays_income_tax',
    'has_pf_esi',
    'has_bank_account',
    'has_eshram',
    'has_ayushman',
    'has_ration_card',
    'has_gas',
    'lives_in_city',
    'owns_house',
    'expecting',
    'young_daughter',
    'elder_70',
  ].map((key) => [key, null]),
) as unknown as Answers
const first: Eligibility = { answers: unanswered, answered_at: null, income_in_app: 12_000 }

// ---------------------------------------------------------------------------- the list
describe('government schemes', () => {
  const showList = (...schemes: SchemeSummary[]) => {
    api.eligibility.mockResolvedValue({ ...first, answers: { ...unanswered, age: 34, gender: 'woman' } })
    api.schemes.mockResolvedValue(schemes)
    return renderWithProviders(<SchemesPage />, { auth })
  }

  it('offers the questions first and shows all schemes by subject, without judging', async () => {
    showList(summary('pension', 'Pension'), summary('insurance', 'Insurance', { group: 'financial', needs_check: true }))
    expect(await screen.findByRole('link', { name: 'Start the questions' })).toHaveAttribute('href', '/worker/help/questions')
    expect(api.schemes).toHaveBeenCalledWith('en')
    expect(screen.getByRole('heading', { name: 'All schemes' })).toBeInTheDocument()
    expect(screen.getByText('Pension and old age')).toBeInTheDocument()
    expect(screen.getByText('Help with money, insurance, bank')).toBeInTheDocument()
    // A subject without schemes is not shown.
    expect(screen.queryByText('Housing')).not.toBeInTheDocument()
    expect(screen.getAllByText(/we have not checked everything yet/i)).toHaveLength(1)
    expect(screen.queryByText('May suit you')).not.toBeInTheDocument()
  })

  it('puts what may suit first and hides the rest behind a tap', async () => {
    const user = userEvent.setup()
    showList(
      summary('a', 'Not now', { match: 'not_now', reason: 'You are 18 to 40 years old' }),
      summary('b', 'Good one', { match: 'suits' }),
      summary('c', 'Perhaps', { match: 'maybe' }),
      summary('d', 'Card', { match: 'have' }),
    )
    expect(await screen.findByText(/only a hint.*the government office decides/i)).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(expect.arrayContaining(['May be relevant to you', 'One more thing to check']))
    expect(screen.getByRole('link', { name: 'Change my answers' })).toBeInTheDocument()
    // Open questions are counted, and are not a "no".
    expect(screen.getByText('You answered 2 of 17 questions.')).toBeInTheDocument()
    expect(screen.getByText(/does not count as “no”/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Answer more questions' })).toHaveAttribute('href', '/worker/help/questions?more')
    const others = screen.getByText('You may not meet the conditions (1)').closest('details')!
    expect(others).not.toHaveAttribute('open')
    await user.click(screen.getByText('You may not meet the conditions (1)'))
    expect(within(others).getByText('A listed condition: You are 18 to 40 years old')).toBeInTheDocument()
    expect(screen.getByText('You already have (1)')).toBeInTheDocument()
  })

  it('shows how far an application is', async () => {
    showList(summary('pension', 'Pension', { application: { status: 'applied', applied_on: '2026-12-10', note: null, follow_up_on: null, updated_at: '2026-12-10T10:00:00Z' } }))
    const mine = within((await screen.findByRole('heading', { name: 'Schemes I noted' })).closest('section')!)
    expect(mine.getByText('You have applied.')).toBeInTheDocument()
  })

  it('says so when nothing is loaded, and when loading fails', async () => {
    showList()
    expect(await screen.findByText('No schemes are loaded yet')).toBeInTheDocument()
  })

  it('can be tried again after an error', async () => {
    const user = userEvent.setup()
    api.eligibility.mockResolvedValue(first)
    api.schemes.mockRejectedValueOnce(new ApiError(503, 'unavailable', 'The server is busy.')).mockResolvedValue([summary('pension', 'Pension')])
    renderWithProviders(<SchemesPage />, { auth })
    expect(await screen.findByText('The server is busy.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByText('Pension and old age')).toBeInTheDocument()
  })
})

// ---------------------------------------------------------------------------- the questions
describe('short questions', () => {
  const showQuestions = (saved: Eligibility = first) => {
    api.eligibility.mockResolvedValue(saved)
    api.saveAnswers.mockResolvedValue(saved)
    if (!api.schemes.getMockImplementation()) api.schemes.mockResolvedValue([])
    return renderWithProviders(
      <Routes>
        <Route path="/worker/help/questions" element={<QuestionsPage />} />
        <Route path="/worker/help/schemes" element={<p>the list of schemes</p>} />
      </Routes>,
      { auth, route: '/worker/help/questions' },
    )
  }
  const question = (name: RegExp) => screen.findByRole('heading', { level: 2, name })
  /** A single tap: user-event would count quick clicks at the same place as a double click. */
  const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

  const typeAndNext = async (label: string, value: string) => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
    tap('Next')
  }
  const NOT_SURE = 'Not sure / Skip this one'

  it('counts every question once, from the first to the last, and saves after every answer', async () => {
    showQuestions()
    const seen: string[] = []
    const next = async (name: RegExp) => {
      await question(name)
      seen.push(screen.getByText(/^Question \d+ of \d+$/).textContent!)
    }
    await next(/how old are you/i)
    await typeAndNext('In years', '34')
    await next(/woman or a man/i)
    tap('Woman')
    // The salaries agreed in the app are a starting point.
    await next(/how much do you earn/i)
    expect(screen.getByLabelText(/all homes together/i)).toHaveValue('12000')
    tap('Next')
    await next(/savings account/i)
    tap('Yes')
    await next(/income tax/i)
    tap('No')
    fireEvent.click(await screen.findByRole('button', { name: /^Continue \(/ }))
    const rest: [RegExp, string][] = [
      [/pf|esi/i, 'No'],
      [/e-shram/i, NOT_SURE],
      [/ration card/i, 'Yes'],
      [/ayushman/i, 'No'],
      [/70/, 'No'],
      [/gas/i, 'No'],
      [/daughter/i, 'Yes'],
      [/child|pregnant|baby/i, 'No'],
      [/city/i, 'Yes'],
      [/house/i, 'No'],
    ]
    for (const [name, answer] of rest) {
      await next(name)
      tap(answer)
    }
    await next(/all of you earn/i)
    tap('Up to ₹3 lakh (about ₹25,000 a month)')
    expect(await screen.findByText('the list of schemes')).toBeInTheDocument()

    // 1, 2, 3, … without a gap and without the same number twice.
    expect(seen.map((words) => Number(words.split(' ')[1]))).toEqual(seen.map((_, place) => place + 1))
    expect(seen.at(-1)).toBe(`Question ${seen.length} of ${seen.length}`)
    expect(api.saveAnswers).toHaveBeenCalledTimes(seen.length)
    expect(api.saveAnswers).toHaveBeenLastCalledWith({
      ...unanswered,
      age: 34,
      gender: 'woman',
      monthly_income: 12_000,
      has_bank_account: true,
      pays_income_tax: false,
      has_pf_esi: false,
      has_eshram: null, // not sure stays open, it never becomes a "no"
      has_ration_card: true,
      has_ayushman: false,
      elder_70: false,
      has_gas: false,
      high_earner: true, // 12,000 is more than 10,000: not asked
      young_daughter: true,
      expecting: 'no',
      lives_in_city: true,
      owns_house: false,
      family_income: 'up_to_3_lakh',
    })
  })

  const firstFive = async () => {
    await question(/how old are you/i)
    await typeAndNext('In years', '34')
    await question(/woman or a man/i)
    tap('Woman')
    await question(/how much do you earn/i)
    tap(NOT_SURE)
    await question(/savings account/i)
    tap('Yes')
    await question(/income tax/i)
    tap('No')
  }

  it('shows a first result after five questions, and says that open questions are not a “no”', async () => {
    api.schemes.mockResolvedValue([summary('a', 'Good one', { match: 'suits' }), summary('b', 'Perhaps', { match: 'maybe' }), summary('c', 'Not now', { match: 'not_now' })])
    showQuestions()
    await firstFive()
    expect(await screen.findByRole('heading', { name: 'Your first result' })).toBeInTheDocument()
    expect(await screen.findByText('Good one')).toBeInTheDocument()
    expect(screen.getByText('This scheme may be relevant to you.')).toBeInTheDocument()
    expect(screen.getByText('You may need to check one more requirement.')).toBeInTheDocument()
    expect(screen.queryByText('Not now')).not.toBeInTheDocument()
    // Four answers and one "not sure".
    expect(screen.getByText('It is based on 4 questions only.')).toBeInTheDocument()
    expect(screen.getByText(/does not count as “no”/i)).toBeInTheDocument()
    tap('See the schemes now')
    expect(await screen.findByText('the list of schemes')).toBeInTheDocument()
    expect(api.saveAnswers).toHaveBeenLastCalledWith(expect.objectContaining({ monthly_income: null, has_pf_esi: null, family_income: null }))
  })

  it('continues at the same question after a refresh, and still shows the first result', async () => {
    api.schemes.mockResolvedValue([])
    const { unmount } = showQuestions()
    await question(/how old are you/i)
    await typeAndNext('In years', '34')
    await question(/woman or a man/i)
    unmount()
    showQuestions({ ...first, answers: { ...unanswered, age: 34 }, answered_at: '2026-12-15T06:00:00Z' })
    await question(/woman or a man/i)
    tap('Woman')
    await question(/how much do you earn/i)
    tap(NOT_SURE)
    await question(/savings account/i)
    tap('Yes')
    await question(/income tax/i)
    tap('No')
    expect(await screen.findByRole('heading', { name: 'Your first result' })).toBeInTheDocument()
  })

  it('says why it asks about money', async () => {
    showQuestions()
    await question(/how old are you/i)
    expect(screen.queryByText(/helps us check which schemes/i)).not.toBeInTheDocument()
    tap(NOT_SURE)
    await question(/woman or a man/i)
    tap('Woman')
    await question(/how much do you earn/i)
    expect(screen.getByText(/helps us check which schemes may be relevant to you. you can skip/i)).toBeInTheDocument()
  })

  it('does not take the second tap of a double tap as the next answer', async () => {
    const user = userEvent.setup()
    showQuestions()
    await question(/how old are you/i)
    tap(NOT_SURE)
    await question(/woman or a man/i)
    await user.dblClick(screen.getByRole('button', { name: 'Woman' }))
    await question(/how much do you earn/i)
    tap(NOT_SURE)
    await question(/savings account/i)
    await user.dblClick(screen.getByRole('button', { name: 'Yes' }))
    expect(await question(/income tax/i)).toBeInTheDocument()
  })

  it('explains a number that cannot be right', async () => {
    const user = userEvent.setup()
    showQuestions()
    await question(/how old are you/i)
    await user.type(screen.getByLabelText('In years'), '7')
    tap('Next')
    expect(screen.getByText('Enter an age from 14 to 100.')).toBeInTheDocument()
    expect(screen.getByText('Question 1 of 17')).toBeInTheDocument()
  })

  it('goes back one question and still knows the answer', async () => {
    showQuestions()
    await question(/how old are you/i)
    tap(NOT_SURE)
    await question(/woman or a man/i)
    tap('Man')
    await question(/how much do you earn/i)
    tap('Back')
    await question(/woman or a man/i)
    expect(screen.getByRole('button', { name: 'Man' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('can be finished early, with the number that is typed', async () => {
    const user = userEvent.setup()
    showQuestions({ ...first, answers: { ...unanswered, age: 30, has_gas: true }, answered_at: '2026-12-01T10:00:00Z' })
    await question(/how old are you/i)
    const age = screen.getByLabelText('In years')
    expect(age).toHaveValue('30')
    await user.clear(age)
    await user.type(age, '41')
    tap('Save and see the schemes')
    await screen.findByText('the list of schemes')
    expect(api.saveAnswers).toHaveBeenCalledWith({ ...unanswered, age: 41, has_gas: true })
  })

  it('stays and shows the reason when saving fails', async () => {
    showQuestions({ ...first, answered_at: '2026-12-01T10:00:00Z' })
    api.saveAnswers.mockRejectedValue(new ApiError(0, 'network_error', 'No connection.'))
    await question(/how old are you/i)
    tap(NOT_SURE)
    expect(await screen.findByText('No connection.')).toBeInTheDocument()
    tap('Save and see the schemes')
    await waitFor(() => expect(api.saveAnswers).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('Your last answer is not saved yet')).toBeInTheDocument()
    expect(screen.queryByText('the list of schemes')).not.toBeInTheDocument()
  })

  it('deletes all answers only after asking once more', async () => {
    showQuestions({ ...first, answered_at: '2026-12-01T10:00:00Z' })
    api.deleteAnswers.mockResolvedValue(undefined)
    await question(/how old are you/i)
    tap('Delete all my answers')
    expect(api.deleteAnswers).not.toHaveBeenCalled()
    tap('Delete all my answers')
    await screen.findByText('the list of schemes')
    expect(api.deleteAnswers).toHaveBeenCalledTimes(1)
  })
})

// ---------------------------------------------------------------------------- one scheme
describe('a scheme', () => {
  const showScheme = (scheme: SchemeDetail = pension) => {
    api.scheme.mockResolvedValue(scheme)
    return renderWithProviders(
      <Routes>
        <Route path="/worker/help/schemes/:slug" element={<SchemePage />} />
      </Routes>,
      { auth, route: '/worker/help/schemes/pension' },
    )
  }

  it('shows everything needed to apply', async () => {
    showScheme({ ...pension, match: 'maybe' })
    expect(await screen.findByRole('heading', { level: 1, name: 'Pension' })).toBeInTheDocument()
    expect(api.scheme).toHaveBeenCalledWith('pension', 'en')
    expect(screen.getByText('₹3,000 a month from the age of 60')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Fits you' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Please check' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Does not fit you' })).toBeInTheDocument()
    expect(screen.getByText('Go to a service centre.')).toBeInTheDocument()
    expect(screen.getByText('You can apply online or at an office.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /call 1800-267-6888/i })).toHaveAttribute('href', 'tel:18002676888')
    expect(screen.getByRole('link', { name: 'Apply on the official site' })).toHaveAttribute('href', 'https://maandhan.in/apply')
    expect(screen.getByRole('link', { name: 'Open the official page' })).toHaveAttribute('rel', 'noreferrer')
    expect(screen.getByText('We compared this with the official pages on 24 Dec 2026.')).toBeInTheDocument()
  })

  it('does not judge before the questions are answered', async () => {
    showScheme()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.queryByText(/only a hint/i)).not.toBeInTheDocument()
  })

  it('warns when facts could not be checked', async () => {
    showScheme({ ...pension, needs_check: true, check_note: 'The amount differs between two official pages.' })
    expect(await screen.findByText('Please check first')).toBeInTheDocument()
    expect(screen.getByText('The amount differs between two official pages.')).toBeInTheDocument()
  })

  it('says when a scheme is not translated yet', async () => {
    localStorage.setItem('benefitshare.language', 'hi')
    showScheme()
    expect(await screen.findByText('इस पेज का अनुवाद अभी नहीं हुआ है।')).toBeInTheDocument()
    localStorage.clear()
  })

  it('remembers papers, also when two are ticked right after each other', async () => {
    const answers: (() => void)[] = []
    api.savePaper.mockImplementation((kind: string) => new Promise((resolve) => answers.push(() => resolve({ kind, valid_until: null }))))
    showScheme()
    const aadhaar = await screen.findByRole('checkbox', { name: 'Aadhaar card' })
    const passbook = screen.getByRole('checkbox', { name: 'Bank passbook' })
    fireEvent.click(aadhaar)
    fireEvent.click(passbook)
    answers.forEach((answer) => answer())
    await waitFor(() => expect(passbook).toBeChecked())
    expect(aadhaar).toBeChecked()
    // "One of these papers" cannot be ticked: nobody would know which one.
    expect(screen.queryByRole('checkbox', { name: /voter id/i })).not.toBeInTheDocument()
  })

  it('keeps a note about the application', async () => {
    const user = userEvent.setup()
    showScheme()
    await user.click(await screen.findByRole('button', { name: 'Save' }))
    expect(screen.getByText('Choose one answer.')).toBeInTheDocument()
    expect(api.saveApplication).not.toHaveBeenCalled()

    api.saveApplication.mockResolvedValue({ status: 'applied', applied_on: '2026-12-10', note: 'Receipt 42', follow_up_on: '2027-01-10', updated_at: '2026-12-15T06:00:00Z' })
    await user.click(screen.getByRole('radio', { name: 'I have applied' }))
    fireEvent.change(screen.getByLabelText(/when did you apply/i), { target: { value: '2026-12-10' } })
    await user.type(screen.getByLabelText(/note for yourself/i), ' Receipt 42 ')
    fireEvent.change(screen.getByLabelText(/remind me on/i), { target: { value: '2027-01-10' } })
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.saveApplication).toHaveBeenCalledWith('pension', { status: 'applied', applied_on: '2026-12-10', note: 'Receipt 42', follow_up_on: '2027-01-10' })
    expect(await screen.findByRole('button', { name: 'Remove this note' })).toBeInTheDocument()

    api.deleteApplication.mockResolvedValue(undefined)
    await user.click(screen.getByRole('button', { name: 'Remove this note' }))
    await user.click(within(screen.getByRole('group', { name: 'Remove this note' })).getByRole('button', { name: 'Remove this note' }))
    await waitFor(() => expect(screen.getByRole('radio', { name: 'I have applied' })).not.toBeChecked())
    expect(screen.queryByRole('button', { name: 'Remove this note' })).not.toBeInTheDocument()
  })

  it('sends no date while the worker only plans to apply', async () => {
    const user = userEvent.setup()
    api.saveApplication.mockResolvedValue({ status: 'planned', applied_on: null, note: null, follow_up_on: null, updated_at: '2026-12-15T06:00:00Z' })
    showScheme()
    await user.click(await screen.findByRole('radio', { name: 'I want to apply' }))
    expect(screen.queryByLabelText(/when did you apply/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.saveApplication).toHaveBeenCalledWith('pension', { status: 'planned', applied_on: null, note: null, follow_up_on: null })
  })
})

// ---------------------------------------------------------------------------- papers
describe('my papers', () => {
  const showPapers = (...papers: Paper[]) => {
    api.papers.mockResolvedValue(papers)
    return renderWithProviders(<PapersPage />, { auth })
  }

  it('is a private checklist that asks for no numbers', async () => {
    showPapers({ kind: 'aadhaar', valid_until: null })
    expect(await screen.findByRole('checkbox', { name: 'Aadhaar card' })).toBeChecked()
    expect(screen.getAllByRole('checkbox')).toHaveLength(12)
    expect(screen.getByText(/only you can see this list\. we never ask for the numbers/i)).toBeInTheDocument()
    // Copies are a separate page, and only what the worker puts there.
    expect(screen.getByRole('link', { name: /copies/i })).toHaveAttribute('href', '/worker/help/copies')
  })

  it('does not lose the first of two papers that are ticked quickly', async () => {
    const answers: (() => void)[] = []
    api.savePaper.mockImplementation((kind: string) => new Promise((resolve) => answers.push(() => resolve({ kind, valid_until: null }))))
    showPapers()
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Aadhaar card' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'PAN card' }))
    answers.forEach((answer) => answer())
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'PAN card' })).toBeChecked())
    expect(screen.getByRole('checkbox', { name: 'Aadhaar card' })).toBeChecked()
  })

  it('leaves the switch as it was when saving fails', async () => {
    api.savePaper.mockRejectedValue(new ApiError(0, 'network_error', 'No connection.'))
    showPapers()
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Voter ID' }))
    expect(await screen.findByText('No connection.')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Voter ID' })).not.toBeChecked()
  })

  it('removes a paper again', async () => {
    api.removePaper.mockResolvedValue(undefined)
    showPapers({ kind: 'pan', valid_until: null })
    const pan = await screen.findByRole('checkbox', { name: 'PAN card' })
    fireEvent.click(pan)
    await waitFor(() => expect(pan).not.toBeChecked())
    expect(api.removePaper).toHaveBeenCalledWith('pan')
  })

  it('notices when the income certificate has expired', async () => {
    api.savePaper.mockImplementation(async (kind: string, valid_until: string | null) => ({ kind, valid_until }))
    showPapers({ kind: 'income_certificate', valid_until: '2026-12-14' }, { kind: 'aadhaar', valid_until: null })
    expect(await screen.findByText('This paper has expired.')).toBeInTheDocument()
    // Only this paper has a date.
    const until = screen.getByLabelText(/valid until/i)
    fireEvent.change(until, { target: { value: '2027-12-14' } })
    await waitFor(() => expect(screen.queryByText('This paper has expired.')).not.toBeInTheDocument())
    expect(api.savePaper).toHaveBeenCalledWith('income_certificate', '2027-12-14')
  })
})
