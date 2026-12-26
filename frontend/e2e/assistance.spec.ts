/** Help with money from a household, and help with papers from a volunteer. */
import { checkPages } from './pages'
import { agreeOnWork, agreeToTerms, emailLink, expect, joinAsWorker, newEmail, newPhone, openHousehold, operator, PASSWORD, test } from './support'

test('a worker asks a household for help with money', async ({ device }) => {
  test.setTimeout(240_000)
  const home = await device()
  const phone = await device()

  await test.step('they already work together', async () => {
    const code = await openHousehold(home)
    await joinAsWorker(phone)
    await agreeOnWork(home, phone, code)
  })

  await test.step('the worker asks', async () => {
    await phone.goto('/worker/help/money-help')
    await phone.getByRole('button', { name: 'Ask for help' }).click()
    await phone.getByText('Doctor, medicine', { exact: true }).click()
    await phone.getByLabel('How much do you need? (₹)').fill('4000')
    await expect(phone.getByRole('checkbox', { name: 'Kumar family' })).toBeChecked()
    await phone.getByLabel(/Do you want to say more/).fill('My son needs medicine.')
    await phone.getByRole('button', { name: 'Next', exact: true }).click()
    // One look at who will see what, before anything is shared.
    await expect(phone.getByText('These homes will see it:')).toBeVisible()
    await phone.getByRole('button', { name: 'Share it now' }).click()
    await expect(phone.getByText('Sent. We tell you when a home answers.')).toBeVisible()
  })

  await test.step('the household promises some money and gives a part of it', async () => {
    await home.goto('/employer/requests')
    await expect(home.getByText('My son needs medicine.')).toBeVisible()
    await home.getByRole('button', { name: 'I want to help' }).click()
    await home.getByLabel('How much do you want to give? (₹)').fill('1500')
    await home.getByRole('button', { name: 'Tell Lakshmi' }).click()
    await expect(home.getByText('You want to give ₹1,500.')).toBeVisible()
    await home.getByRole('button', { name: 'I gave money' }).click()
    await home.getByLabel('How much did you give? (₹)').fill('1000')
    await home.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(home.getByText('You gave ₹1,000.')).toBeVisible()
    await expect(home.getByText('You want to give ₹500 more.')).toBeVisible()
  })

  await test.step('the worker sees it and confirms the money', async () => {
    await phone.reload()
    // What the household wrote down counts as received only after the worker says so.
    await expect(phone.getByText('Homes wrote down ₹1,000 more. Please check it below. ₹500 is promised. ₹2,500 is still missing.')).toBeVisible()
    await phone.getByRole('button', { name: /^Yes/ }).click()
    await expect(phone.getByText('You said this is correct.')).toBeVisible()
    await expect(phone.getByText('You got ₹1,000 so far. ₹500 is promised. ₹2,500 is still missing.')).toBeVisible()
  })

  await test.step('the salary is not touched', async () => {
    await phone.goto('/worker/earnings')
    await expect(phone.locator('main')).toContainText('₹12,000')
    await expect(phone.locator('main')).not.toContainText('₹1,000')
  })

  await test.step('the pages fit on a narrow phone', async () => {
    await checkPages(phone, 'aid-worker', ['/worker/dashboard', '/worker/help/money-help'])
    await checkPages(home, 'aid-home', ['/employer/dashboard', '/employer/requests'])
  })
})

test('a volunteer helps a worker with papers', async ({ device }) => {
  test.setTimeout(240_000)
  // A city of its own: other tests run at the same time.
  const city = `Testpur ${newPhone()}`
  const helper = await device()
  const phone = await device()
  const name = `Meera Joshi ${newPhone()}`

  await test.step('somebody offers to help, without an account at first', async () => {
    const email = newEmail('volunteer')
    await helper.goto('/')
    await helper.getByRole('link', { name: 'I want to help workers with papers and forms' }).click()
    await expect(helper.getByRole('link', { name: 'Continue with my mobile number' })).toBeVisible()
    await helper.getByRole('link', { name: 'New account with an email' }).click()
    await helper.getByLabel('Your name').fill(name)
    await helper.getByLabel('Email').fill(email)
    await helper.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await helper.getByLabel('Type the password again').fill(PASSWORD)
    await helper.getByRole('button', { name: 'Create an account' }).click()
    await expect(helper.getByRole('heading', { name: 'Check your email' })).toBeVisible()
    await helper.goto(await emailLink(helper, email))
    await agreeToTerms(helper)
    await helper.getByRole('button', { name: 'Continue' }).click()
    await expect(helper.getByRole('heading', { level: 1, name: 'Volunteer' })).toBeVisible()
    await helper.getByText('Bank account', { exact: true }).click()
    await helper.getByLabel('City').fill(city)
    await helper.getByLabel(/In which areas/).fill('Madhapur')
    await helper.getByText('Sat, Sun, morning', { exact: true }).click()
    await helper.getByLabel('Mobile number').fill(newPhone())
    await helper.getByRole('button', { name: 'Offer my help' }).click()
    await expect(helper.getByText('Thank you! We will call you soon.')).toBeVisible()
  })

  await test.step('the team approves', async () => {
    const block = operator('list-volunteers')
      .split(/\r?\n\r?\n/)
      .find((text) => text.includes(name))
    const id = /[0-9a-f-]{36}/.exec(block ?? '')?.[0]
    expect(id, 'the new volunteer in the list').toBeTruthy()
    operator('approve-volunteer', '--id', id!, '--identity-checked')
  })

  await test.step('a worker asks for help', async () => {
    await joinAsWorker(phone)
    await phone.goto('/worker/help/paper-help')
    await phone.getByRole('button', { name: 'Ask for help' }).click()
    await phone.getByText('Bank account', { exact: true }).click()
    await phone.getByLabel('City').fill(city)
    await phone.getByLabel(/^Area/).fill('Madhapur')
    await phone.getByRole('button', { name: 'Ask volunteers' }).click()
    await expect(phone.getByText('No volunteer has answered yet.')).toBeVisible()
  })

  await test.step('the volunteer sees the request without a name, and offers help', async () => {
    await helper.reload()
    await expect(helper.getByText('In your area')).toBeVisible()
    await expect(helper.locator('main')).not.toContainText('Lakshmi')
    await helper.getByRole('button', { name: 'I can help' }).click()
    await helper.getByLabel(/A few words for the worker/).fill('Saturday at the bank?')
    await helper.getByRole('button', { name: 'Send my offer' }).click()
    await expect(helper.getByText('Waiting for the worker’s answer.')).toBeVisible()
    await checkPages(helper, 'volunteer-offered', ['/employer/volunteer'])
  })

  await test.step('after a yes both see how to reach each other', async () => {
    await phone.reload()
    await checkPages(phone, 'paper-offer', ['/worker/dashboard', '/worker/help/paper-help'])
    await phone.goto('/worker/help/paper-help')
    await phone.getByRole('banner').getByRole('combobox').selectOption('en')
    await expect(phone.getByRole('link', { name: /Call/ })).toHaveCount(0)
    await phone.getByRole('button', { name: 'Yes, please help me' }).click()
    await expect(phone.getByRole('link', { name: /Call/ })).toBeVisible()
    await helper.goto('/employer/volunteer')
    await helper.getByRole('banner').getByRole('combobox').selectOption('en')
    await expect(helper.getByText('You help Lakshmi Devi.')).toBeVisible()
    await expect(helper.getByRole('link', { name: /Call/ })).toBeVisible()
    await checkPages(phone, 'paper-matched', ['/worker/help/paper-help'])
    await checkPages(helper, 'volunteer-matched', ['/employer/volunteer'])
  })

  await test.step('when all is done, the number disappears again', async () => {
    await phone.getByRole('banner').getByRole('combobox').selectOption('en')
    await phone.getByRole('button', { name: 'Everything is done' }).click()
    await expect(phone.getByText('Older requests')).toBeVisible()
    await helper.reload()
    await helper.getByRole('banner').getByRole('combobox').selectOption('en')
    await expect(helper.getByText('Earlier', { exact: true })).toBeVisible()
    await expect(helper.getByRole('link', { name: /Call/ })).toHaveCount(0)
  })
})
