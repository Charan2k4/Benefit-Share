/** The website as an installed app: what it needs, what it keeps on the phone, and what happens offline. */
import { expect, joinAsWorker, test } from './support'

test('the browser gets everything it needs to install the app', async ({ page, request }) => {
  await page.goto('/')
  const address = await page.locator('link[rel="manifest"]').getAttribute('href')
  const manifest = await (await request.get(address!)).json()
  expect(manifest).toMatchObject({ name: 'BenefitShare', display: 'standalone', start_url: '/' })
  for (const icon of manifest.icons as { src: string; sizes: string }[]) {
    const real = await page.evaluate(async (src) => {
      const picture = await createImageBitmap(await (await fetch(src)).blob())
      return `${picture.width}x${picture.height}`
    }, icon.src)
    expect(real, icon.src).toBe(icon.sizes)
  }
})

test('the app opens offline, and nothing personal is kept by the service worker', async ({ device }) => {
  const page = await device()
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await joinAsWorker(page)
  await page.goto('/worker/earnings')
  await page.goto('/worker/profile')
  await expect(page.getByRole('heading', { level: 1, name: 'My profile' })).toBeVisible()

  const kept = await page.evaluate(async () => {
    const paths: string[] = []
    for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) paths.push(new URL(request.url).pathname)
    return paths
  })
  expect(kept).toContain('/index.html')
  expect(kept.filter((path) => path !== '/index.html' && !path.startsWith('/assets/'))).toEqual([])

  await page.context().setOffline(true)
  await page.reload()
  await expect(page.getByText(/internet/i).first()).toBeVisible()
  await expect(page.getByText('Lakshmi Devi')).toBeHidden()

  await page.context().setOffline(false)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'My profile' })).toBeVisible()
})

test('pages are served with the security rules of the website', async ({ request }) => {
  const headers = (await request.get('/')).headers()
  expect(headers['content-security-policy']).toContain("script-src 'self'")
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'")
  expect(headers['permissions-policy']).toContain('camera=(self)')
})
