/*
 * Lets phones install BenefitShare and open it without a connection.
 *
 * Only the app's own files are kept: the page, its scripts and its styles.
 * Answers of the API and of Supabase are never touched or stored, so no
 * personal, salary or login data can end up here. Without a connection the
 * app opens and says that it cannot reach the server.
 */
const STORE = 'benefitshare-files-v1'
// Every address of the app is the same page. It is always kept under this one
// name: real addresses can contain login codes and private links.
const PAGE = '/index.html'

async function keepPage(response) {
  const store = await caches.open(STORE)
  const page = await response.clone().text()
  const known = await store.match(PAGE)
  if (known && (await known.text()) === page) return

  // A new version: get the files it starts with, then forget those of the old one.
  const files = [...page.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1])
  await store.addAll(files)
  await store.put(PAGE, response.clone())
  for (const request of await store.keys()) {
    const { pathname } = new URL(request.url)
    if (pathname !== PAGE && !files.includes(pathname)) await store.delete(request)
  }
}

const isAppPage = (response) => response.ok && (response.headers.get('Content-Type') ?? '').startsWith('text/html')

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil(fetch('/', { cache: 'no-cache' }).then((response) => (isAppPage(response) ? keepPage(response) : undefined)))
})

self.addEventListener('activate', (event) => {
  const forgetOld = async () => {
    for (const name of await caches.keys()) if (name !== STORE) await caches.delete(name)
    await self.clients.claim()
  }
  event.waitUntil(forgetOld())
})

/** Always the newest version; the kept page only when there is no connection. */
async function openPage(event) {
  try {
    const response = await fetch(event.request)
    if (isAppPage(response)) event.waitUntil(keepPage(response.clone()).catch(() => undefined))
    return response
  } catch {
    return (await caches.match(PAGE)) ?? Response.error()
  }
}

/** Names of these files contain a fingerprint of their contents, so a kept one is never out of date. */
async function openFile(request) {
  const kept = await caches.match(request)
  if (kept) return kept
  const response = await fetch(request)
  const isFile = response.ok && !(response.headers.get('Content-Type') ?? '').startsWith('text/html')
  if (isFile) await (await caches.open(STORE)).put(request, response.clone())
  return response
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  if (request.mode === 'navigate') event.respondWith(openPage(event))
  else if (url.pathname.startsWith('/assets/')) event.respondWith(openFile(request))
})
