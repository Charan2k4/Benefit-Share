/** Schemes, papers, the money plan, savings and the Employment Passport of a working worker. */
import { checkPage, checkPages } from './pages'
import { agreeOnWork, expect, joinAsWorker, openHousehold, test } from './support'

const HELP = ['', '/schemes', '/questions', '/papers', '/copies', '/money', '/plan', '/savings', '/passport', '/money-help', '/paper-help'].map((path) => `/worker/help${path}`)

test('help pages before anything is filled in', async ({ device }) => {
  const page = await device()
  await joinAsWorker(page)
  await page.getByRole('navigation', { name: 'Main menu' }).last().getByRole('link', { name: 'Help' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Help' })).toBeVisible()
  await checkPages(page, 'help', HELP)
})

test('a worker finds schemes, plans money and shows the passport', async ({ device }) => {
  test.setTimeout(240_000)
  const home = await device()
  const phone = await device()

  await test.step('there is confirmed work and a payment', async () => {
    const code = await openHousehold(home)
    await joinAsWorker(phone)
    const job = await agreeOnWork(home, phone, code)
    await home.goto(`/employer/workers/${job}`)
    await home.getByRole('button', { name: 'Salary paid' }).click()
    await home.getByLabel('Amount (₹)').fill('7000')
    await home.getByRole('button', { name: 'Save', exact: true }).click()
    // The person and the amount once more, before it is written down.
    await expect(home.getByText('You paid Lakshmi Devi')).toBeVisible()
    await home.getByRole('button', { name: 'Yes, save' }).click()
    await expect(home.getByText('Saved. The worker will be asked to check it.')).toBeVisible()
  })

  await test.step('the payment counts as received only after the worker says so', async () => {
    await phone.goto('/worker/dashboard')
    await expect(phone.getByText('₹7,000 is recorded as paid. Did you get it?')).toBeVisible()
    await phone.goto('/worker/earnings')
    await phone.goto('/worker/work')
    await phone.getByRole('link', { name: /Kumar family/ }).click()
    await phone.getByRole('button', { name: 'Yes, correct' }).click()
    await expect(phone.getByText('You said this is correct.')).toBeVisible()
    const month = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 7)
    await checkPage(phone, `${new URL(phone.url()).pathname.replace('/worker/work/', '/documents/employment/')}/statement/${month}`, 'worker-statement-paid')
    await expect(phone.locator('body')).toContainText('Confirmed by both')
  })

  await test.step('a few answers are enough to see which schemes may suit', async () => {
    await phone.goto('/worker/help/schemes')
    await phone.getByRole('link', { name: 'Start the questions' }).click()
    await phone.getByLabel('In years').fill('34')
    await phone.getByRole('button', { name: 'Next' }).click()
    await phone.getByRole('button', { name: 'Woman' }).click()
    // The agreed salary is already filled in.
    await expect(phone.getByLabel(/All homes together/)).toHaveValue('12000')
    await phone.getByRole('button', { name: 'Next' }).click()
    await phone.getByRole('button', { name: 'Yes' }).click() // bank account
    await phone.getByRole('button', { name: 'No', exact: true }).click() // income tax
    // Five questions are enough for a first result. Then the worker goes on.
    await expect(phone.getByRole('heading', { name: 'Your first result' })).toBeVisible()
    await expect(phone.getByText('It is based on 5 questions only.')).toBeVisible()
    await phone.getByRole('button', { name: /^Continue \(/ }).click()
    // A refresh keeps the place and the answers.
    await expect(phone.getByText(/^Question 6 of/)).toBeVisible()
    await phone.reload()
    await expect(phone.getByText(/^Question 6 of/)).toBeVisible()
    await phone.getByRole('button', { name: 'No', exact: true }).click() // PF or ESI
    await phone.getByRole('button', { name: 'Yes' }).click() // e-Shram
    await phone.getByRole('button', { name: 'Save and see the schemes' }).click()
    await expect(phone.getByRole('heading', { name: 'May be relevant to you' })).toBeVisible()
    await expect(phone.getByText('You already have (2)')).toBeVisible()
  })

  const scheme = await test.step('the worker opens one, ticks a paper and writes down the application', async () => {
    const section = phone.locator('section').filter({ has: phone.getByRole('heading', { name: 'May be relevant to you' }) })
    await section.getByRole('link').first().click()
    await expect(phone.getByRole('heading', { name: 'What you get' })).toBeVisible()
    await phone.getByRole('checkbox').first().click()
    await expect(phone.getByRole('checkbox').first()).toBeChecked()
    await phone.getByText('I have applied', { exact: true }).click()
    await phone.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(phone.getByText('Saved.')).toBeVisible()
    const path = new URL(phone.url()).pathname
    await phone.goto('/worker/help/papers')
    await expect(phone.getByRole('checkbox', { checked: true })).toHaveCount(1)
    await phone.goto('/worker/help/schemes')
    await expect(phone.getByRole('region', { name: 'Schemes I noted' }).getByText('You have applied.')).toBeVisible()
    return path
  })

  await test.step('the money plan counts the payment and what the worker writes down', async () => {
    await phone.goto('/worker/help/plan')
    await expect(phone.getByText('You have ₹7,000 left this month.')).toBeVisible()
    await phone.getByRole('button', { name: 'I spent money' }).click()
    await phone.getByText('Food', { exact: true }).click()
    await phone.getByLabel('How much? (₹)').fill('2500')
    await phone.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(phone.getByText('You have ₹4,500 left this month.')).toBeVisible()
  })

  await test.step('the worker saves for a goal', async () => {
    await phone.goto('/worker/help/savings')
    await phone.getByText('Add a goal').click()
    await phone.getByLabel('What do you save for?').fill('School fees')
    await phone.getByLabel('How much do you need? (₹)').fill('6000')
    await phone.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(phone.getByText('₹0 of ₹6,000')).toBeVisible()
    await phone.getByRole('button', { name: 'Put money aside' }).click()
    await phone.getByLabel('How much? (₹)').fill('1500')
    await phone.getByLabel('For what?').selectOption('School fees')
    await phone.getByRole('button', { name: 'Save', exact: true }).first().click()
    await expect(phone.getByText('You have put aside ₹1,500.')).toBeVisible()
    await expect(phone.getByText('₹1,500 of ₹6,000')).toBeVisible()
  })

  await test.step('a new household opens the passport without an account, until the link is stopped', async () => {
    await phone.goto('/worker/help/passport')
    await phone.getByText('Kumar family: Cooking and cleaning').click()
    await phone.getByRole('button', { name: 'See how it looks' }).click()
    await expect(phone.getByText('This is what people see')).toBeVisible()
    await phone.getByLabel(/Who is it for/).fill('Mrs. Rao')
    await phone.getByRole('button', { name: 'Make a link' }).click()
    const link = await phone.getByText(/^http.*\/passport\//).innerText()
    const stranger = await device()
    const path = new URL(link).pathname
    await checkPage(stranger, path, 'passport-public-en')
    await expect(stranger.getByText('Kumar family')).toBeVisible()
    await expect(stranger.getByText(/12,000|7,000/)).toHaveCount(0)
    const inHindi = await device('hi')
    await checkPage(inHindi, path, 'passport-public-hi')

    await phone.getByRole('button', { name: 'Stop this link' }).click()
    await phone.getByRole('group', { name: 'Stop this link' }).getByRole('button', { name: 'Stop this link' }).click()
    await expect(phone.getByText(/^You stopped it on/)).toBeVisible()
    await expect(phone.getByText('Your link is ready')).toBeHidden()
    await stranger.reload()
    await expect(stranger.getByText('Ask the worker for a new link.')).toBeVisible()
  })

  await test.step('every page with data fits on a narrow phone', () => checkPages(phone, 'help-busy', [...HELP, scheme]))
})
