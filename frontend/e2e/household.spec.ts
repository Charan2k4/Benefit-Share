/** One household and one worker, from the first invitation to the end of a month. */
import { checkPage, checkPages } from './pages'
import { agreeOnWork, expect, joinAsWorker, openHousehold, test } from './support'

test('a household and a worker work together', async ({ device }) => {
  test.setTimeout(240_000)
  const home = await device()
  const phone = await device()

  const job = await test.step('the worker joins with the shared link and the employer approves', async () => {
    const code = await openHousehold(home)
    await joinAsWorker(phone)
    return agreeOnWork(home, phone, code)
  })

  await test.step('the worker confirms the terms, starts work and finishes', async () => {
    await phone.goto('/worker/dashboard')
    // Agreed, received so far, still to come: the lines add up.
    await expect(phone.getByText(/^Agreed for /)).toBeVisible()
    await expect(phone.getByText('Still to come')).toBeVisible()
    await expect(phone.getByRole('main')).toContainText('₹12,000')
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
    await phone.getByText('Family', { exact: true }).click()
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
      checkPages(home, 'employer-busy', ['/employer/dashboard', '/employer/workers', `/employer/workers/${job}`, `/employer/workers/${job}/days`, `/employer/workers/${job}/history`, `/employer/workers/${job}/end`, '/employer/numbers', '/employer/calendar', '/employer/requests', '/employer/notifications']),
      checkPages(phone, 'worker-busy', ['/worker/dashboard', '/worker/work', `/worker/work/${job}`, `/worker/work/${job}/days`, `/worker/work/${job}/history`, `/worker/work/${job}/end`, '/worker/pay-per-hour', '/worker/numbers', '/worker/earnings', '/worker/calendar', '/worker/leave', '/worker/notifications']),
    ])
  })

  await test.step('the household ends the work step by step, and the worker confirms the last day', async () => {
    for (const page of [home, phone]) {
      await page.reload()
      await page.getByRole('banner').getByRole('combobox').selectOption('en')
    }
    await home.goto(`/employer/workers/${job}/end`)
    const next = home.getByRole('button', { name: 'Next', exact: true })
    await expect(home.getByText('Step 1 of 7')).toBeVisible()
    await next.click()
    await expect(home.getByText('Step 2 of 7')).toBeVisible()
    // Only a month that is not over yet needs an agreement about its salary.
    const wholeMonth = home.getByText(/^Pay the whole month/)
    if (await wholeMonth.isVisible()) await wholeMonth.click()
    for (const step of [3, 4, 5, 6, 7]) {
      await next.click()
      await expect(home.getByText(`Step ${step} of 7`)).toBeVisible()
    }
    await home.getByRole('button', { name: 'End the work now' }).click()
    await expect(home.getByRole('heading', { name: 'The work has ended' })).toBeVisible()
    await home.getByRole('link', { name: 'Open the records' }).click()
    await expect(home.getByText('The other side has not confirmed the last working day yet.')).toBeVisible()

    await phone.goto(`/worker/work/${job}`)
    await phone.getByRole('button', { name: 'Yes, this is right' }).click()
    await expect(phone.getByText('Both sides confirmed the last working day.')).toBeVisible()
    await phone.goto(`/worker/work/${job}/history`)
    await expect(phone.getByRole('main')).toContainText('Work ended.')
    await expect(phone.getByRole('main')).toContainText('By the employer')
    await phone.goto('/worker/work-history')
    await expect(phone.getByText('Confirmed by both')).toBeVisible()
  })

  await test.step('the letter and the salary statement can be read on a phone', async () => {
    const month = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 7)
    // The letter was created with the last step.
    await checkPage(phone, `/documents/employment/${job}/letter`, 'worker-letter')
    await expect(phone.locator('body')).toContainText('Kumar family')
    await checkPage(phone, `/documents/employment/${job}/statement/${month}`, 'worker-statement')
    await expect(phone.locator('body')).toContainText('₹12,000')
  })
})
