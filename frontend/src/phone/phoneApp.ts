/**
 * What differs inside the Android and iOS app (Capacitor). The app shows the
 * same pages as the website; these functions replace the few things that a
 * browser does and an app has to do itself.
 */
import { Capacitor } from '@capacitor/core'
import { env } from '@/utils/env'

export const isPhoneApp = () => Capacitor.isNativePlatform()

const SHARED_FILES = 'shared'

/** "https://our.site/connect/AB12?x=1" → "/connect/AB12?x=1". Null: not an address of this app. */
export function pathOfLink(link: string, appUrl = env.appUrl): string | null {
  try {
    const url = new URL(link)
    if (!appUrl || url.origin !== new URL(appUrl).origin) return null
    // Never "//somewhere": that would leave the app.
    return `/${url.pathname.replace(/^\/+/, '')}${url.search}${url.hash}`
  } catch {
    return null
  }
}

export async function startPhoneApp() {
  const [{ App }, { SplashScreen }, { Filesystem, Directory }] = await Promise.all([
    import('@capacitor/app'),
    import('@capacitor/splash-screen'),
    import('@capacitor/filesystem'),
  ])
  // Android's back button: one page back, and out of the app on the first page.
  await App.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) window.history.back()
    else void App.minimizeApp()
  })
  // Links in emails, QR codes and WhatsApp open the app. A full page load, so that Supabase sees a login code.
  await App.addListener('appUrlOpen', ({ url }) => {
    const path = pathOfLink(url)
    if (path) window.location.assign(path)
  })
  await SplashScreen.hide()
  // Salary files that were passed on earlier must not stay in the app's storage.
  await Filesystem.rmdir({ path: SHARED_FILES, directory: Directory.Cache, recursive: true }).catch(() => undefined)
}

export async function printPage() {
  if (!isPhoneApp()) return window.print()
  const { Printer } = await import('@capgo/capacitor-printer')
  await Printer.printWebView({ name: document.title })
}

const asBase64 = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })

/** A browser puts the file in Downloads. The app asks where to save it or whom to send it to. */
export async function saveFile(file: Blob, name: string) {
  if (!isPhoneApp()) {
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = name
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    return
  }
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')])
  const { uri } = await Filesystem.writeFile({
    path: `${SHARED_FILES}/${name}`,
    directory: Directory.Cache,
    data: await asBase64(file),
    recursive: true,
  })
  await Share.share({ files: [uri] }).catch((error: Error) => {
    if (!/cancel/i.test(error.message)) throw error // closing the list again is no error
  })
}
