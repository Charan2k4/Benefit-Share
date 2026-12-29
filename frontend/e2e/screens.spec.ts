/** Every page of every role before anything has happened. Pages with data are checked in household.spec.ts. */
import { checkPage, checkPages, PICTURES } from './pages'
import { expect, joinAsAgency, joinAsEmployer, joinAsSociety, joinAsWorker, test } from './support'

test('public pages', async ({ device }) => {
  test.setTimeout(180_000)
  const page = await device(null)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'English' })).toBeVisible()
  await page.screenshot({ path: `${PICTURES}/public-language.png`, fullPage: true })
  for (const language of ['en', 'hi']) {
    await page.evaluate((code) => localStorage.setItem('benefitshare.language', code), language)
    for (const path of ['/', '/login', '/login?for=worker', '/login?for=employer', '/login?for=volunteer', '/login?for=operator', '/login?for=employer&with=phone', '/register', '/register?as=employer', '/register?as=society', '/register?as=staffing_agency', '/register?as=volunteer', '/volunteer', '/login?for=organisation', '/forgot-password', '/lost-number', '/privacy', '/terms', '/delete-account']) {
      await checkPage(page, path, `public-${language}-${path.replace(/\W+/g, '-')}`)
    }
  }
})

test('pages of a worker without a household', async ({ device }) => {
  const page = await device()
  await joinAsWorker(page)
  await checkPages(page, 'worker', ['/worker/dashboard', '/worker/work', '/worker/work-history', '/worker/pay-per-hour', '/worker/numbers', '/worker/close-account', '/worker/earnings', '/worker/calendar', '/worker/leave', '/worker/profile', '/worker/organisations', '/worker/volunteer', '/worker/notifications'])
})

test('pages of an employer without a worker', async ({ device }) => {
  const page = await device()
  await joinAsEmployer(page)
  await checkPages(page, 'employer', ['/employer/dashboard', '/employer/workers', '/employer/numbers', '/employer/close-account', '/employer/calendar', '/employer/requests', '/employer/profile', '/employer/volunteer', '/employer/notifications'])
})

test('pages of a society', async ({ device }) => {
  const page = await device()
  await joinAsSociety(page)
  await checkPages(page, 'society', ['/society/dashboard', '/society/households', '/society/workers', '/society/helpers', '/society/report', '/society/numbers', '/society/close-account', '/society/profile', '/society/volunteer', '/society/notifications'])
})

test('pages of a staffing agency', async ({ device }) => {
  const page = await device()
  await joinAsAgency(page)
  await checkPages(page, 'agency', ['/agency/dashboard', '/agency/workers', '/agency/placements', '/agency/replacements', '/agency/working-today', '/agency/reports', '/agency/numbers', '/agency/close-account', '/agency/profile', '/agency/volunteer', '/agency/notifications'])
})
