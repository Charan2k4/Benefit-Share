/** A society with a home, a worker of that home and its own staff. Three phones, three logins. */
import { checkPages } from './pages'
import { agreeOnWork, expect, joinAsSociety, joinAsWorker, newPhone, openHousehold, test } from './support'

test('a society, a household and a worker agree on what the society may know', async ({ device }) => {
  test.setTimeout(240_000)
  const [office, home, phone] = [await device(), await device(), await device()]
  const society = await joinAsSociety(office)
  const code = await openHousehold(home)
  const number = newPhone()
  await joinAsWorker(phone, 'Lakshmi Devi', number)
  await agreeOnWork(home, phone, code, { salary: '12345' })

  // The society writes down a building and asks the home.
  await office.goto('/society/households')
  await office.getByText('Buildings', { exact: true }).click()
  await office.getByLabel('Name of the building').fill('Tower A')
  await office.getByRole('button', { name: 'Add a building' }).click()
  await expect(office.getByText('Homes: 0')).toBeVisible()
  await office.getByLabel('Household Code').fill(code)
  await office.getByLabel('Building', { exact: true }).selectOption('Tower A')
  await office.getByLabel(/Flat or house number/).fill('402')
  await office.getByRole('button', { name: 'Ask this home' }).click()
  await expect(office.getByText(/You asked on .* No answer yet\./)).toBeVisible()

  // The household says yes.
  await home.goto('/employer/dashboard')
  await home.getByRole('link', { name: new RegExp(`${society} asks if your home belongs to it`) }).first().click()
  await expect(home.getByText(`Is your home in ${society}?`)).toBeVisible()
  await home.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(home.getByText('No new requests')).toBeVisible()
  await office.goto('/society/households')
  await expect(office.getByText('People who work there: 1')).toBeVisible()
  await expect(office.getByText('Tower A, 402')).toBeVisible()

  // The worker is added by number and says yes.
  await office.goto('/society/workers')
  await office.getByLabel('Name of the worker').fill('Lakshmi')
  await office.getByLabel('Mobile number').fill(number)
  await office.getByRole('button', { name: 'Ask this worker' }).click()
  await expect(office.getByText('Asked on', { exact: false })).toBeVisible()
  await phone.goto('/worker/organisations')
  await phone.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(phone.getByText('You are registered in this society.')).toBeVisible()

  // Where the worker works: first the worker, then the household.
  await office.goto('/society/workers')
  await office.getByRole('link', { name: /Lakshmi Devi/ }).click()
  await office.getByLabel('Home', { exact: true }).selectOption({ label: 'Kumar family, Tower A, 402' })
  await office.getByRole('button', { name: 'Ask both' }).click()
  await expect(office.getByText('Waiting for the worker')).toBeVisible()
  await phone.goto('/worker/dashboard')
  await phone.getByRole('link', { name: /do you work at Kumar family/ }).first().click()
  await phone.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(phone.getByText('Homes they know')).toBeVisible()
  await home.goto('/employer/requests')
  await expect(home.getByText('Does Lakshmi Devi work in your home?')).toBeVisible()
  await home.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(home.getByText('No new requests')).toBeVisible()

  // An identity check. A document number is refused.
  await office.reload()
  await expect(office.getByText(/Both said yes on/)).toBeVisible()
  await office.getByRole('button', { name: 'Write down a check' }).click()
  await office.getByLabel(/^Note/).fill('Aadhaar 1234 5678 9012')
  await office.getByRole('button', { name: 'Save this check' }).click()
  await expect(office.getByText('Please do not write the number of a document.')).toBeVisible()
  await office.getByLabel(/^Note/).fill('Saw the card')
  await office.getByRole('button', { name: 'Save this check' }).click()
  await expect(office.getByText('A society has checked the identity')).toBeVisible()
  await phone.reload()
  await expect(phone.getByText('Saw the card')).toBeVisible()
  await phone.goto('/worker/profile')
  await expect(phone.getByText('A society has checked your identity.')).toBeVisible()

  // Somebody who works for the society itself.
  await office.goto('/society/workers')
  await office.getByLabel('Name of the worker').fill('Ravi Mali')
  await office.getByLabel('Mobile number').fill(newPhone())
  await office.getByText('For the society itself').click()
  await office.getByLabel('Job', { exact: true }).fill('Gardener')
  await office.getByRole('button', { name: 'Ask this worker' }).click()
  await expect(office.getByRole('link', { name: /Ravi Mali Gardener/ })).toBeVisible()

  // The report has numbers and files, and no money anywhere.
  await office.goto('/society/report')
  await expect(office.getByText('Homes that joined')).toBeVisible()
  const [file] = await Promise.all([office.waitForEvent('download'), office.getByRole('button', { name: /List of workers/ }).click()])
  expect(file.suggestedFilename()).toBe('workers.csv')
  const worker = (await office.goto('/society/workers'), await office.getByRole('link', { name: /Lakshmi Devi/ }).getAttribute('href'))!
  for (const path of ['/society/dashboard', '/society/households', '/society/workers', worker, '/society/report', '/society/profile', '/society/notifications']) {
    await office.goto(path)
    await expect(office.locator('h1')).toBeVisible()
    await office.waitForLoadState('networkidle')
    expect(await office.locator('body').innerText(), path).not.toMatch(/₹|12,?345/)
  }

  await checkPages(office, 'society-busy', ['/society/dashboard', '/society/households', '/society/workers', worker, '/society/report', '/society/profile', '/society/notifications'])
  await checkPages(phone, 'worker-society', ['/worker/organisations', '/worker/notifications'])
  await checkPages(home, 'employer-society', ['/employer/profile', '/employer/notifications'])
})
