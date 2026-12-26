/**
 * Draws every app icon from one design: `npm run icons` (needs Google Chrome).
 * The website's icons go to public/, those of the Android and iOS app into
 * their projects. Change the design here, never single pictures.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const GREEN = '#263d38'
const SAND = '#f8f6f0'

// "Hand with heart", the same drawing as in src/components/Logo.tsx (Lucide, ISC licence). 24 by 24.
const HAND = `<g fill="none" stroke="${SAND}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
<path d="M11 14h2a2 2 0 1 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 16"/>
<path d="m7 20 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a2 2 0 0 0-2.75-2.91l-4.2 3.9"/>
<path d="m2 15 6 6"/><path d="M19.5 8.5c.7-.7 1.5-1.6 1.5-2.7A2.73 2.73 0 0 0 16 4a2.78 2.78 0 0 0-5 1.8c0 1.2.8 2 1.5 2.8L16 12Z"/></g>`

/** `hand`: its share of the width. `corner`: 0 is a square, 50 a circle, null has no background. */
function icon({ hand, corner }) {
  const scale = (100 * hand) / 24
  const edge = (100 - 24 * scale) / 2
  const background = corner === null ? '' : `<rect width="100" height="100" rx="${corner}" fill="${GREEN}"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${background}<g transform="translate(${edge} ${edge}) scale(${scale})">${HAND}</g></svg>`
}

const rounded = icon({ hand: 0.64, corner: 24 })
const round = icon({ hand: 0.56, corner: 50 })
const full = icon({ hand: 0.6, corner: 0 }) // the phone cuts the corners itself
const safe = icon({ hand: 0.5, corner: 0 }) // everything inside the middle circle that no phone cuts off
const splash = icon({ hand: 0.12, corner: 0 }) // iOS cuts off the sides
const layer = icon({ hand: 0.42, corner: null }) // Android: the drawing alone, on a background colour

const pictures = [
  ['public/icons/icon-192.png', rounded, 192],
  ['public/icons/icon-512.png', rounded, 512],
  ['public/icons/maskable-512.png', safe, 512],
  ['public/icons/apple-touch-icon.png', full, 180],
]
if (existsSync(join(root, 'android'))) {
  for (const [name, size] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
    const folder = `android/app/src/main/res/mipmap-${name}`
    pictures.push([`${folder}/ic_launcher.png`, rounded, size])
    pictures.push([`${folder}/ic_launcher_round.png`, round, size])
    pictures.push([`${folder}/ic_launcher_foreground.png`, layer, (size * 108) / 48])
  }
}
if (existsSync(join(root, 'ios'))) {
  pictures.push(['ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', full, 1024])
  pictures.push(['ios/App/App/Assets.xcassets/Splash.imageset/splash.png', splash, 2732])
}

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
for (const [file, drawing, size] of pictures) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${drawing}`)
  mkdirSync(dirname(join(root, file)), { recursive: true })
  // Apple refuses icons with transparent parts.
  await page.screenshot({ path: join(root, file), omitBackground: drawing !== full && drawing !== splash })
}
await browser.close()
writeFileSync(join(root, 'public/favicon.svg'), `${rounded}\n`)
console.log(`${pictures.length + 1} pictures written.`)
