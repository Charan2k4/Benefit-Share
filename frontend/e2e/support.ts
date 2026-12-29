/** Accounts, emails and operator commands for the browser tests. */
import { execFileSync } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { expect, test as base, type Browser, type BrowserContext, type Page } from '@playwright/test'

export { expect }

const AUTH = 'http://127.0.0.1:8101'
export const SMS_CODE = '123456'
export const PASSWORD = 'Testing2026'

/** 10 digits; a new number for every account. */
export const newPhone = () => `9${String(randomInt(0, 1_000_000_000)).padStart(9, '0')}`
export const newEmail = (who: string) => `${who}-${randomInt(0, 1_000_000_000)}@example.com`

/** Everything the pages of a device complain about: script errors and failed requests of our own servers. */
export function watchForProblems(device: BrowserContext): string[] {
  const problems: string[] = []
  device.on('weberror', (event) => problems.push(`script error: ${event.error().message}`))
  // Something the website's security rules (vercel.json) do not allow.
  device.on('console', (message) => {
    if (/Content Security Policy|Permissions policy/i.test(message.text())) problems.push(message.text())
  })
  device.on('response', (response) => {
    if (response.status() >= 500) problems.push(`${response.status()} ${response.url()}`)
  })
  return problems
}

/** A separate phone (or computer): own storage, own login. The language question is already answered. */
export async function newDevice(browser: Browser, language: 'en' | 'hi' | null = 'en', options: Parameters<Browser['newContext']>[0] = {}): Promise<Page> {
  const context = await browser.newContext(options)
  if (language) {
    await context.addInitScript((code) => {
      if (!location.protocol.startsWith('http')) return // an empty tab has no storage
      if (!localStorage.getItem('benefitshare.language')) localStorage.setItem('benefitshare.language', code)
    }, language)
  }
  return context.newPage()
}

/** The newest link that was "sent" to this address. */
export async function emailLink(page: Page, email: string): Promise<string> {
  let link = ''
  await expect
    .poll(async () => {
      const mails = (await (await page.request.get(`${AUTH}/test/inbox`, { params: { email } })).json()) as { link: string }[]
      link = mails.at(-1)?.link ?? ''
      return link
    })
    .not.toBe('')
  return link
}

/** Run one of the BenefitShare team's commands (python -m app.cli …) on the test database. */
export function operator(...args: string[]): string {
  const python = process.platform === 'win32' ? '../backend/.venv/Scripts/python.exe' : '../backend/.venv/bin/python'
  return execFileSync(python, ['-m', 'tests.e2e.cli', ...args], { cwd: '../backend', encoding: 'utf-8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
}

export async function enterPhoneAndCode(page: Page, phone: string) {
  await page.getByLabel('Your mobile number').fill(phone)
  await page.getByRole('button', { name: 'I log in with my mobile number' }).click()
  await expect(page.getByRole('heading', { name: 'Check your SMS' })).toBeVisible()
  // The sixth digit sends the code, there is no button to press.
  await page.getByLabel('Type the code from the SMS').fill(SMS_CODE)
}

export async function logInWithEmail(page: Page, who: 'employer' | 'organisation' | 'volunteer' | 'operator', email: string, password = PASSWORD) {
  await page.goto(`/login?for=${who}`)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Log in' }).click()
}

/** Nobody gets an account without agreeing to the terms. */
export const agreeToTerms = (page: Page) => page.getByRole('checkbox', { name: /I have read the terms/ }).check()

const menu = (page: Page) => expect(page.getByRole('navigation', { name: 'Main menu' }).first()).toBeAttached()

/** Workers join and log in with a mobile number, in the same way. */
export async function joinAsWorker(page: Page, name = 'Lakshmi Devi', phone = newPhone()): Promise<string> {
  await page.goto('/login?for=worker')
  await enterPhoneAndCode(page, phone)
  await page.getByLabel('What is your name?').fill(name)
  await agreeToTerms(page)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /namaste/i })).toBeVisible()
  return phone
}

/** Everybody else joins with an email, and opens the link in it. */
export async function confirmEmail(page: Page, as: 'employer' | 'volunteer' | 'staffing_agency', name: string, email: string) {
  await page.goto(`/register?as=${as}`)
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(email)
  await choosePassword(page, email)
}

async function choosePassword(page: Page, email: string) {
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByLabel('Type the password again').fill(PASSWORD)
  await page.getByRole('button', { name: 'Join' }).click()
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
  await page.goto(await emailLink(page, email))
}

/** Returns the email. */
export async function joinAsEmployer(page: Page, name = 'Ravi Kumar', email = newEmail('employer')): Promise<string> {
  await confirmEmail(page, 'employer', name, email)
  await agreeToTerms(page)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /namaste/i })).toBeVisible()
  return email
}

/** Sends the application of a staffing agency. Returns the email. */
export async function applyAsAgency(page: Page, company: string): Promise<string> {
  const email = newEmail('agency')
  await confirmEmail(page, 'staffing_agency', 'Meera Joshi', email)
  await page.getByLabel('Company name').fill(company)
  await page.getByLabel('Phone number').fill(newPhone())
  await page.getByLabel('City').fill('Hyderabad')
  await page.getByLabel('Areas you serve').fill('Madhapur, Kondapur')
  await page.getByRole('button', { name: 'Send application' }).click()
  await expect(page.getByText('Your application is waiting for review.')).toBeVisible()
  return email
}

/** After the yes of the team. */
export async function startAsAgency(page: Page) {
  await page.getByRole('button', { name: 'Check again' }).click()
  await agreeToTerms(page)
  await page.getByRole('button', { name: 'Agree and continue' }).click()
  await menu(page)
}

/** Asks to join, is approved with a command of the BenefitShare team, and opens the dashboard. */
export async function joinAsAgency(page: Page, company = `Helping Hands ${randomInt(0, 1_000_000)}`): Promise<string> {
  await applyAsAgency(page, company)
  // One block per application, the id on its first line.
  const block = operator('list-applications')
    .split(/\r?\n\r?\n/)
    .find((text) => text.includes(company))
  const id = /[0-9a-f-]{36}/.exec(block ?? '')?.[0]
  expect(id, `the application of ${company}`).toBeTruthy()
  operator('approve-application', '--id', id!)
  await startAsAgency(page)
  return company
}

/** Opens an invitation of a society, chooses a password and confirms the email. */
export async function acceptInvitation(page: Page, link: string, email: string, name: string) {
  const { pathname, search } = new URL(link)
  await page.goto(pathname + search)
  await expect(page.getByLabel('Email')).toHaveValue(email)
  await choosePassword(page, email)
  await page.getByLabel('What is your name?').fill(name)
  await page.getByLabel(/phone number/i).fill(newPhone())
  await agreeToTerms(page)
  await page.getByRole('button', { name: 'Continue' }).click()
  await menu(page)
}

/** The team adds the society and invites its first administrator. */
export async function joinAsSociety(page: Page, society = `Green Meadows ${randomInt(0, 1_000_000)}`): Promise<string> {
  const email = newEmail('society')
  const created = operator('create-society', '--name', society, '--address', 'Plot 12, MG Road', '--city', 'Hyderabad', '--state', 'Telangana')
  const invited = operator('invite-admin', '--society-id', /[0-9a-f-]{36}/.exec(created)![0], '--email', email)
  await acceptInvitation(page, /https?:\/\/\S+/.exec(invited)![0], email, 'Anita Shah')
  return society
}

/** The first login of the team is made in the Supabase Dashboard, its role with a command on the server. */
export async function joinAsOperator(page: Page, name = 'Asha Menon'): Promise<string> {
  const email = newEmail('team')
  await page.request.post(`${AUTH}/test/login`, { data: { email, password: PASSWORD } })
  operator('create-operator', '--email', email, '--name', name)
  await logInWithEmail(page, 'operator', email)
  await agreeToTerms(page)
  await page.getByRole('button', { name: 'Agree and continue' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'BenefitShare team' })).toBeVisible()
  return email
}

/** A new employer names the household. Returns the Household Code. */
export async function openHousehold(home: Page, name = 'Kumar family'): Promise<string> {
  await joinAsEmployer(home)
  await home.goto('/employer/profile')
  await home.getByLabel('Name of your household').fill(name)
  await home.getByLabel('Name of your household').press('Enter')
  await expect(home.getByText('Saved.').first()).toBeVisible()
  await home.goto('/employer/requests')
  await expect(home.getByText('No new requests')).toBeVisible()
  return home.getByText(/^[A-Z2-9]{8}$/).innerText()
}

/** The worker asks with the shared link, the employer approves with times and a salary. Returns the id of the work. */
export async function agreeOnWork(home: Page, phone: Page, code: string, { household = 'Kumar family', worker = 'Lakshmi Devi', salary = '12000' } = {}): Promise<string> {
  await phone.goto(`/connect/${code}`)
  await expect(phone.getByText(household)).toBeVisible()
  await phone.getByRole('button', { name: 'Yes, send my request' }).click()
  await expect(phone.getByText('Your request is waiting for approval.').first()).toBeVisible()

  await home.goto('/employer/requests')
  await home.getByRole('button', { name: 'Approve', exact: true }).click()
  await home.getByLabel('Work', { exact: true }).fill('Cooking and cleaning')
  // Every day, all day, so the rest of the test works at any time.
  await home.getByRole('button', { name: 'Sunday' }).click()
  await home.getByLabel('From', { exact: true }).fill('00:01')
  await home.getByLabel('Until').fill('23:59')
  await home.getByRole('button', { name: 'Next', exact: true }).click()
  await home.getByLabel(/Monthly salary/).fill(salary)
  await home.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(home.getByText('Step 3 of 3: check and approve')).toBeVisible()
  await home.getByRole('button', { name: 'Approve', exact: true }).click()
  await expect(home.getByText(`${worker} has joined your household.`)).toBeVisible()

  await home.goto('/employer/workers')
  const link = await home.getByRole('link', { name: new RegExp(worker) }).first().getAttribute('href')
  return link!.split('/').at(-1)!
}

/** Fails when a page has a script error or a server error. */
export const test = base.extend<{ device: (language?: 'en' | 'hi' | null) => Promise<Page> }>({
  device: async ({ browser }, provide) => {
    const problems: string[][] = []
    const pages: Page[] = []
    await provide(async (language = 'en') => {
      const page = await newDevice(browser, language)
      problems.push(watchForProblems(page.context())) // this list grows while the test runs
      pages.push(page)
      return page
    })
    expect(problems.flat()).toEqual([])
    await Promise.all(pages.map((page) => page.context().close()))
  },
})
