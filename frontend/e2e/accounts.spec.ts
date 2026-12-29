/** Joining and logging in, for all kinds of accounts. */
import {
  acceptInvitation,
  agreeToTerms,
  emailLink,
  enterPhoneAndCode,
  expect,
  joinAsAgency,
  joinAsEmployer,
  joinAsSociety,
  joinAsWorker,
  logInWithEmail,
  newEmail,
  newPhone,
  operator,
  PASSWORD,
  SMS_CODE,
  test,
} from './support'

test('a worker chooses a language, joins with a mobile number and stays logged in', async ({ device }) => {
  const page = await device(null)
  const phone = newPhone()
  await page.goto('/')
  // Every language introduces itself in its own script.
  await expect(page.getByRole('button', { name: 'हिन्दी' })).toBeVisible()
  await page.getByRole('button', { name: 'English' }).click()
  await page.getByRole('link', { name: /I work in homes/ }).click()

  await page.getByLabel('Your mobile number').fill('12345')
  await page.getByRole('button', { name: 'I log in with my mobile number' }).click()
  await expect(page.getByText('Enter a mobile number with 10 digits.')).toBeVisible()
  await page.getByLabel('Your mobile number').fill(phone)
  await page.getByRole('button', { name: 'I log in with my mobile number' }).click()
  await expect(page.getByText(/ask for a new code in \d+ seconds/)).toBeVisible()
  await page.getByLabel('Type the code from the SMS').fill('000000')
  await expect(page.getByText(/This code is not correct/)).toBeVisible()
  await page.getByLabel('Type the code from the SMS').fill(SMS_CODE)

  // Whoever came through "I work in homes" is not asked again who they are.
  await page.getByLabel('What is your name?').fill('Lakshmi Devi')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText('Please tick the box first.')).toBeVisible()
  await agreeToTerms(page)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: 'Namaste, Lakshmi' })).toBeVisible()
  await expect(page).toHaveURL(/\/worker\/dashboard$/)
  await expect(page.getByText('Signed in as: Worker')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Namaste, Lakshmi' })).toBeVisible()

  // Pages of other roles are closed, whatever address is typed.
  for (const other of ['/employer/dashboard', '/society/dashboard', '/office/dashboard', '/agency/dashboard', '/volunteering/dashboard', '/operator/dashboard']) {
    await page.goto(other)
    await expect(page.getByRole('heading', { name: 'This page is not for your account' })).toBeVisible()
  }

  // Log out on the Profile page, then log in again: the account is still there.
  await page.goto('/worker/profile')
  await page.getByRole('main').getByRole('button', { name: 'Log out' }).click()
  await expect(page.getByText('You have logged out.')).toBeVisible()
  await enterPhoneAndCode(page, phone)
  await expect(page.getByRole('heading', { name: 'Namaste, Lakshmi' })).toBeVisible()
})

test('the language can be changed on a phone after logging in, and is remembered', async ({ device }) => {
  const page = await device()
  const phone = await joinAsWorker(page)
  await page.getByRole('banner').getByRole('combobox').selectOption('hi')
  await expect(page.getByRole('heading', { name: 'नमस्ते, Lakshmi' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'नमस्ते, Lakshmi' })).toBeVisible()

  // On another phone, the language comes from the profile.
  const other = await device()
  await other.goto('/login?for=worker')
  await enterPhoneAndCode(other, phone)
  await expect(other.getByRole('heading', { name: 'नमस्ते, Lakshmi' })).toBeVisible()
})

test('a mobile number alone opens no household account', async ({ device }) => {
  const page = await device()
  await page.goto('/login?for=employer&with=phone')
  await enterPhoneAndCode(page, newPhone())
  await expect(page.getByRole('heading', { name: 'This account needs an email' })).toBeVisible()
  await page.getByRole('button', { name: 'Join with an email' }).click()
  await expect(page).toHaveURL(/\/register\?as=employer$/)
})

test('one login has one role: the other choice explains it and changes nothing', async ({ device }) => {
  const page = await device()
  await joinAsEmployer(page)
  await expect(page.getByText('Signed in as: Employer')).toBeVisible()
  await page.goto('/login?for=organisation')
  await expect(page.getByRole('heading', { name: 'You already have an account' })).toBeVisible()
  await expect(page.getByText('The role of this login is: Employer.')).toBeVisible()

  // Also with a valid invitation: the employer does not become an administrator.
  const society = /[0-9a-f-]{36}/.exec(operator('create-society', '--name', 'Lake View', '--address', 'Main road', '--city', 'Pune', '--state', 'Maharashtra'))![0]
  const invited = newEmail('invited')
  const link = new URL(/https?:\/\/\S+/.exec(operator('invite-admin', '--society-id', society, '--email', invited))![0])
  await page.goto(link.pathname + link.search)
  await expect(page.getByRole('heading', { name: 'You already have an account' })).toBeVisible()
  await page.getByRole('link', { name: 'Open my account' }).click()
  await expect(page).toHaveURL(/\/employer\/dashboard$/)

  // The same link still works for the invited person, once.
  const office = await device()
  await acceptInvitation(office, link.href, invited, 'Anita Shah')
  await expect(office.getByText('Signed in as: Society administrator')).toBeVisible()
  const late = await device()
  await late.goto(link.pathname + link.search)
  await expect(late.getByText(/This invitation was already used/)).toBeVisible()
})

test('an employer confirms the email, logs in, and can choose a new password', async ({ device }) => {
  const page = await device()
  const email = await joinAsEmployer(page)
  await expect(page).toHaveURL(/\/employer\/dashboard$/)
  await page.goto('/employer/profile')
  await page.getByRole('main').getByRole('button', { name: 'Log out' }).click()

  await logInWithEmail(page, 'employer', email, 'WrongPassword1')
  await expect(page.getByText('The email or the password is not correct.')).toBeVisible()

  await page.getByRole('link', { name: 'I forgot my password' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Send me the link' }).click()
  await expect(page.getByText(/a link is on its way/)).toBeVisible()
  await page.goto(await emailLink(page, email))
  await page.getByLabel('New password').fill('Another2026')
  await page.getByLabel('Type the password again').fill('Another2026')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Your new password is saved')).toBeVisible()
})

test('an email account does not work before the email is confirmed', async ({ device }) => {
  const page = await device()
  const email = newEmail('unconfirmed')
  await page.goto('/register?as=employer')
  await page.getByLabel('Your name').fill('Ravi Kumar')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByLabel('Type the password again').fill(PASSWORD)
  await page.getByRole('button', { name: 'Join' }).click()
  await expect(page.getByText(`We sent a link to ${email}.`)).toBeVisible()
  await logInWithEmail(page, 'employer', email)
  await expect(page.getByText('Please open the link in your email first.')).toBeVisible()
})

test('a staffing agency starts only after it is approved', async ({ device }) => {
  const page = await device()
  const company = await joinAsAgency(page)
  await expect(page).toHaveURL(/\/agency\/dashboard$/)
  await expect(page.getByText(company).first()).toBeVisible()
})

test('a society joins with an invitation, and sees no money', async ({ device }) => {
  const page = await device()
  const society = await joinAsSociety(page)
  await expect(page).toHaveURL(/\/society\/dashboard$/)
  await expect(page.getByText(society).first()).toBeVisible()
  await expect(page.getByRole('main')).not.toContainText('₹')
})
