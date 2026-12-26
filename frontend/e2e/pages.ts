/**
 * Checks for any page on a narrow phone, in English and Hindi: it opens,
 * nothing sticks out at the side, buttons are large enough for a thumb, and no
 * text key is left untranslated. Pictures are saved in node_modules/.e2e/screens.
 */
import { expect, type Page } from '@playwright/test'
import { en } from '../src/i18n/en'

export const PICTURES = 'node_modules/.e2e/screens'

/** A missing translation shows its key, like "home.money". Web addresses look similar, so only our own areas count. */
const KEY = new RegExp(`\\b(${[...new Set(Object.keys(en).map((key) => key.split('.')[0]))].join('|')})\\.[a-zA-Z_]+`)

export async function checkPage(page: Page, path: string, name: string) {
  await page.goto(path)
  await expect(page.locator('h1')).toBeVisible()
  await expect(page.getByRole('status', { name: /loading|लोड/i })).toHaveCount(0)
  await page.waitForLoadState('networkidle')
  // In a picture of the whole page, the bottom menu would cover the middle.
  await page.screenshot({ path: `${PICTURES}/${name}.png`, fullPage: true, style: 'nav.fixed { position: static !important }' })

  const report = await page.evaluate(() => {
    const visible = (element: Element) => {
      const box = element.getBoundingClientRect()
      return box.width > 1 && box.height > 1 && getComputedStyle(element).visibility !== 'hidden'
    }
    const label = (element: Element) => (element.textContent || element.getAttribute('aria-label') || element.outerHTML).trim().slice(0, 60)
    const width = document.documentElement.clientWidth
    return {
      tooWide: Array.from(document.querySelectorAll('main *')).filter((element) => visible(element) && element.getBoundingClientRect().right > width + 1).map(label),
      tooSmall: Array.from(document.querySelectorAll('main button, main select, main input:not([type=checkbox]):not([type=radio])'))
        .filter((element) => visible(element) && element.getBoundingClientRect().height < 44)
        .map(label),
      // Words of the bottom menu that run into the entry next to them.
      crowdedMenu: Array.from(document.querySelectorAll('nav.fixed a'))
        .filter((link) => {
          const words = document.createRange()
          words.selectNodeContents(link)
          return visible(link) && words.getBoundingClientRect().width > link.getBoundingClientRect().width
        })
        .map(label),
      scrollsSideways: document.documentElement.scrollWidth > width,
    }
  })
  expect(report, path).toEqual({ tooWide: [], tooSmall: [], crowdedMenu: [], scrollsSideways: false })
  expect(await page.locator('body').innerText()).not.toMatch(KEY)
}

/** The same pages in both languages, four at a time in their own tabs. The first one must have the language switcher. */
export async function checkPages(page: Page, role: string, paths: string[]) {
  const tabs = await Promise.all([1, 2, 3, 4].map(() => page.context().newPage()))
  for (const language of ['en', 'hi']) {
    await page.goto(paths[0])
    const switcher = page.getByRole('banner').getByRole('combobox')
    if ((await switcher.inputValue()) !== language) {
      const saved = page.waitForResponse((response) => response.url().endsWith('/me/profile') && response.ok())
      await switcher.selectOption(language)
      await saved // otherwise the next page still opens in the old language
    }
    await expect(page.locator('html')).toHaveAttribute('lang', language)
    const waiting = [...paths]
    await Promise.all(
      tabs.map(async (tab) => {
        for (let path = waiting.shift(); path; path = waiting.shift()) {
          await checkPage(tab, path, `${role}-${language}-${path.split('/').slice(2).join('-') || 'start'}`)
        }
      }),
    )
  }
  await Promise.all(tabs.map((tab) => tab.close()))
}
