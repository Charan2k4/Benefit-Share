/** The BenefitShare team approves, invites and pauses. A society's administrator does the same for the office helpers. */
import { checkPages } from './pages'
import { acceptInvitation, applyAsAgency, expect, joinAsEmployer, joinAsOperator, joinAsSociety, logInWithEmail, newEmail, newPhone, startAsAgency, test } from './support'

test('the team answers an agency, invites a society and pauses an account', async ({ device }) => {
  test.setTimeout(240_000)
  const [team, office, agency, home] = [await device(), await device(), await device(), await device()]
  await joinAsOperator(team)
  await expect(team.getByText('Signed in as: Platform operator')).toBeVisible()
  const company = `Helping Hands ${newPhone()}`

  await test.step('a no with a reason, corrected and sent again, then a yes', async () => {
    await applyAsAgency(agency, company)
    await team.goto('/operator/agencies')
    const item = team.getByRole('listitem').filter({ hasText: company })
    await item.getByRole('button', { name: 'Do not approve' }).click()
    await item.getByLabel(/^Reason/).fill('Please add your GST number.')
    await item.getByRole('button', { name: 'Do not approve' }).click()
    await expect(item).toHaveCount(0)

    await agency.getByRole('button', { name: 'Check again' }).click()
    await expect(agency.getByText('Please add your GST number.')).toBeVisible()
    await agency.getByLabel('Company name').fill(company)
    await agency.getByLabel('Phone number').fill(newPhone())
    await agency.getByLabel('City').fill('Hyderabad')
    await agency.getByRole('button', { name: 'Send application' }).click()
    await expect(agency.getByText('Your application is waiting for review.')).toBeVisible()

    await team.reload()
    await item.getByRole('button', { name: 'Approve', exact: true }).click()
    await item.getByRole('button', { name: 'Yes, approve' }).click()
    await expect(item).toHaveCount(0)
    await startAsAgency(agency)
    await expect(agency.getByText('Signed in as: Staffing agency')).toBeVisible()
  })

  await test.step('a society joins only with the link of the team', async () => {
    const society = `Lake View ${newPhone()}`
    const email = newEmail('admin')
    await team.goto('/operator/societies')
    await team.getByRole('textbox', { name: 'Society name' }).fill(society)
    await team.getByLabel('Address').fill('Main road 5')
    await team.getByLabel('City').fill('Pune')
    await team.getByLabel('State').fill('Maharashtra')
    await team.getByRole('button', { name: 'Add a society' }).click()
    await team.getByRole('combobox', { name: 'Society name' }).selectOption({ label: `${society}, Pune` })
    await team.getByLabel('Email of the administrator').fill(email)
    await team.getByRole('button', { name: 'Create a link' }).click()
    const link = await team.getByText(/^http.*\/register\/society\?token=/).innerText()
    await acceptInvitation(office, link, email, 'Anita Shah')
    await expect(office.getByText(society).first()).toBeVisible()
  })

  await test.step('a paused account is closed at once, and works again later', async () => {
    const email = await joinAsEmployer(home, 'Vikram Paused')
    await team.goto('/operator/accounts')
    await team.getByLabel('Name, email or phone number').fill(email)
    await team.getByRole('button', { name: 'Search' }).click()
    await team.getByRole('link', { name: /Vikram Paused/ }).click()
    await team.getByRole('button', { name: 'Pause this account' }).click()
    await team.getByLabel(/^Reason/).fill('Test of the pause')
    await team.getByRole('button', { name: 'Pause this account' }).click()
    await expect(team.getByText('Paused', { exact: true })).toBeVisible()
    await home.reload()
    await expect(home.getByText('Your account is paused')).toBeVisible()
    await team.getByRole('button', { name: 'Let the account work again' }).click()
    await team.getByLabel(/^Reason/).fill('Test is over')
    await team.getByRole('button', { name: 'Let the account work again' }).click()
    await expect(team.getByRole('button', { name: 'Pause this account' })).toBeVisible()
    await home.reload()
    await expect(home.getByRole('heading', { level: 1, name: /Namaste, Vikram/ })).toBeVisible()
  })

  await checkPages(team, 'operator', ['/operator/dashboard', '/operator/agencies', '/operator/volunteers', '/operator/societies', '/operator/accounts', new URL(team.url()).pathname, '/operator/lost-numbers', '/operator/history', '/operator/notifications', '/operator/profile'])
})

test('an office helper sees only what the administrator allows', async ({ device }) => {
  test.setTimeout(240_000)
  const [admin, helper] = [await device(), await device()]
  const society = await joinAsSociety(admin)
  const email = newEmail('helper')
  await admin.goto('/society/helpers')
  await admin.getByLabel('Name of the helper').fill('Kiran Rao')
  await admin.getByLabel('Email').fill(email)
  await admin.getByRole('button', { name: 'Create a link' }).click()
  const link = await admin.getByText(/^http.*\/register\/office\?token=/).innerText()

  // The account alone opens nothing.
  await acceptInvitation(helper, link, email, 'Kiran Rao')
  await expect(helper.getByText('Waiting for approval')).toBeVisible()
  await helper.goto('/office/households')
  await expect(helper.getByRole('main')).not.toContainText('Buildings')

  await admin.reload()
  await admin.getByText(/^Homes: add homes/).first().click()
  await admin.getByRole('button', { name: 'Yes, approve' }).click()
  await expect(admin.getByRole('button', { name: 'End the access' })).toBeVisible()

  await helper.goto('/office/dashboard')
  await expect(helper.getByRole('heading', { level: 1, name: society })).toBeVisible()
  await helper.goto('/office/households')
  await expect(helper.getByText('Buildings', { exact: true })).toBeVisible()
  // A page without the right stays closed, whatever address is typed.
  await helper.goto('/office/workers')
  await expect(helper.getByRole('main')).not.toContainText('Name of the worker')
  await checkPages(helper, 'office', ['/office/dashboard', '/office/households', '/office/notifications', '/office/profile'])
  await checkPages(admin, 'society-helpers', ['/society/helpers', '/society/dashboard'])

  // The administrator ends it: closed from this moment, also for a new login.
  await admin.getByRole('banner').getByRole('combobox').selectOption('en')
  await admin.goto('/society/helpers')
  await admin.getByRole('button', { name: 'End the access' }).click()
  await admin.getByRole('button', { name: 'End the access' }).click()
  await expect(admin.getByRole('heading', { name: 'They help now' })).toBeVisible()
  await expect(admin.getByRole('button', { name: 'End the access' })).toHaveCount(0)
  const other = await device()
  await logInWithEmail(other, 'organisation', email)
  await expect(other.getByText(/ख़त्म हो गया है|has ended/)).toBeVisible()
})
