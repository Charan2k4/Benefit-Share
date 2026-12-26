/** A staffing agency, a household and two workers: a placement, a leave, and somebody who comes instead. */
import type { Page } from '@playwright/test'
import { checkPages } from './pages'
import { expect, joinAsAgency, joinAsWorker, newPhone, openHousehold, test } from './support'

test('an agency places a worker and finds somebody for the leave', async ({ device }) => {
  test.setTimeout(240_000)
  const [office, home, first, second] = [await device(), await device(), await device(), await device()]
  const agency = await joinAsAgency(office)
  const code = await openHousehold(home)
  const people: [Page, string, string][] = [
    [first, 'Lakshmi Devi', newPhone()],
    [second, 'Sunita Bai', newPhone()],
  ]

  await test.step('both workers say yes to the list of the agency', async () => {
    for (const [phone, name, number] of people) {
      await joinAsWorker(phone, name, number)
      await office.goto('/agency/workers')
      await office.getByLabel('Name of the worker').fill(name)
      await office.getByLabel('Mobile number').fill(number)
      await office.getByRole('button', { name: 'Ask this worker' }).click()
      await expect(office.getByText('No answer yet.')).toBeVisible()
      await phone.goto('/worker/organisations')
      await phone.getByRole('button', { name: 'Yes', exact: true }).click()
      await expect(phone.getByText('This agency can suggest homes to you.')).toBeVisible()
    }
  })

  await test.step('the agency suggests a worker; the worker and the household agree', async () => {
    await office.goto('/agency/placements')
    await office.getByLabel('Household Code').fill(code)
    await office.getByRole('button', { name: 'Check Household Code' }).click()
    await office.getByLabel('Name of the worker').selectOption({ label: 'Lakshmi Devi' })
    await office.getByLabel('Work', { exact: true }).fill('Cooking')
    await office.getByText('Monday', { exact: true }).click()
    await office.getByRole('button', { name: 'Ask the worker' }).click()
    await expect(office.getByText('Waiting for the worker to answer.')).toBeVisible()
    await acceptOffer(first)
    await approve(home, 'Lakshmi Devi')
  })

  await test.step('the leave and the search for somebody else are one step', async () => {
    await office.goto('/agency/placements')
    await office.getByRole('button', { name: 'On leave' }).click()
    await office.getByLabel('Last day of leave').fill(inDays(10))
    await office.getByRole('checkbox', { name: /Find somebody for this time/ }).check()
    await office.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(office.getByText(/^On leave\./)).toBeVisible()
    await office.goto('/agency/replacements')
    await expect(office.getByText('Kumar family needs somebody while Lakshmi Devi is on leave.')).toBeVisible()
    await office.getByRole('link', { name: 'Suggest another worker' }).click()
    await expect(office.getByText('Until Lakshmi Devi is back from leave')).toBeVisible()
    await office.getByLabel('Name of the worker').selectOption({ label: 'Sunita Bai' })
    await office.getByRole('button', { name: 'Ask the worker' }).click()
    await expect(office.getByText(/We asked Sunita Bai about Kumar family/)).toBeVisible()
    await acceptOffer(second)
    await approve(home, 'Sunita Bai')
    await office.goto('/agency/replacements')
    await office.getByText('Earlier requests').click()
    await expect(office.getByText(/Sunita Bai came instead/)).toBeVisible()
  })

  await test.step('the pages of the agency hold no wages', async () => {
    const pages = ['dashboard', 'workers', 'placements', 'replacements', 'working-today', 'reports', 'profile', 'notifications'].map((page) => `/agency/${page}`)
    for (const path of pages) {
      await office.goto(path)
      await expect(office.locator('h1')).toBeVisible()
      await office.waitForLoadState('networkidle')
      expect(await office.locator('body').innerText(), path).not.toMatch(/₹|12,?000/)
    }
    await checkPages(office, 'agency-busy', pages)
    await checkPages(first, 'worker-agency', ['/worker/organisations', '/worker/notifications'])
    await expect(first.getByText(agency).first()).toBeAttached()
  })
})

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' })

async function acceptOffer(phone: Page) {
  await phone.goto('/worker/organisations')
  await phone.getByRole('button', { name: 'Yes, I want this work' }).click()
  await expect(phone.getByText('You agreed. The household has not answered yet.')).toBeVisible()
}

async function approve(home: Page, worker: string) {
  await home.goto('/employer/requests')
  await home.getByRole('button', { name: 'Approve', exact: true }).click()
  await home.getByRole('button', { name: 'Next', exact: true }).click()
  await home.getByLabel(/Monthly salary/).fill('12000')
  await home.getByRole('button', { name: 'Next', exact: true }).click()
  await home.getByRole('button', { name: 'Approve', exact: true }).click()
  await expect(home.getByText(`${worker} has joined your household.`)).toBeVisible()
}
