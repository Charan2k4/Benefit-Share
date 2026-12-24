/** One household and one worker, from the first invitation to the end of a month. */
import { checkPages } from './pages'
import { agreeOnWork, expect, joinAsWorker, openHousehold, test } from './support'

test('a household and a worker work together', async ({ device }) => {
  const home = await device()
  const phone = await device()

  const job = await test.step('the worker joins with the shared link and the employer approves', async () => {
    const code = await openHousehold(home)
    await joinAsWorker(phone)
    return agreeOnWork(home, phone, code)
  })

  await test.step('the worker confirms the terms, starts work and finishes', async () => {
    await phone.goto('/worker/dashboard')
    await expect(phone.getByText(/You will get ₹12,000 more this month|₹/).first()).toBeVisible()
    await phone.getByRole('button', { name: 'Start work' }).click()
    await expect(phone.getByText(/You started at/)).toBeVisible()
    await home.goto('/employer/dashboard')
    await expect(home.getByRole('link', { name: /Lakshmi Devi Started at/ })).toBeVisible()
    await phone.getByRole('button', { name: 'Finish work' }).click()
    await expect(phone.getByRole('button', { name: 'Start again' })).toBeVisible()
    await phone.goto('/worker/work')
    await phone.getByRole('link', { name: /Kumar family/ }).click()
    await phone.getByRole('button', { name: 'Yes, this is correct' }).click()
    await expect(phone.getByRole('button', { name: 'Yes, this is correct' })).toHaveCount(0)
  })

  await test.step('the employer confirms the work day', async () => {
    await home.goto('/employer/requests')
    await expect(home.getByRole('heading', { name: 'Work days to confirm' })).toBeVisible()
    await home.getByRole('button', { name: 'Yes, correct' }).click()
    await expect(home.getByRole('heading', { name: 'Work days to confirm' })).toHaveCount(0)
  })

  await test.step('the worker asks for leave and the employer approves', async () => {
    const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' })
    await phone.goto('/worker/leave')
    await phone.getByLabel('First day').fill(tomorrow)
    await phone.getByLabel(/Reason for the family/).fill('A wedding in my village')
    await phone.getByRole('button', { name: 'Send' }).click()
    await expect(phone.getByText('Your leave request is waiting for approval.')).toBeVisible()
    await home.goto('/employer/requests')
    await expect(home.getByText('They wrote: A wedding in my village')).toBeVisible()
    await home.getByRole('button', { name: 'Approve', exact: true }).click()
    await expect(home.getByRole('heading', { name: 'Leave requests' })).toHaveCount(0)
    await phone.goto('/worker/leave')
    await expect(phone.getByText('Your leave is approved.')).toBeVisible()
  })

  await test.step('every page with data fits on a narrow phone', async () => {
    await Promise.all([
      checkPages(home, 'employer-busy', ['/employer/dashboard', '/employer/workers', `/employer/workers/${job}`, `/employer/workers/${job}/days`, '/employer/calendar', '/employer/requests', '/employer/notifications']),
      checkPages(phone, 'worker-busy', ['/worker/dashboard', '/worker/work', `/worker/work/${job}`, `/worker/work/${job}/days`, '/worker/earnings', '/worker/calendar', '/worker/leave', '/worker/notifications']),
    ])
  })
})
