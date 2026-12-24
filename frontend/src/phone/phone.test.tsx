import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InstallApp } from '@/phone/InstallApp'
import { startInstallable } from '@/phone/installable'
import { pathOfLink, printPage, saveFile, startPhoneApp } from '@/phone/phoneApp'
import { renderWithProviders } from '@/test/render'

const phone = vi.hoisted(() => ({
  native: false,
  listeners: {} as Record<string, (event: never) => void>,
  minimizeApp: vi.fn(),
  hide: vi.fn(async () => undefined),
  rmdir: vi.fn(async () => undefined),
  writeFile: vi.fn<(options: { path: string; data: string }) => Promise<{ uri: string }>>(async () => ({ uri: 'file:///cache/shared/salary.csv' })),
  share: vi.fn(async () => undefined),
  printWebView: vi.fn(async () => undefined),
}))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => phone.native } }))
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: async (name: string, listener: (event: never) => void) => {
      phone.listeners[name] = listener
    },
    minimizeApp: phone.minimizeApp,
  },
}))
vi.mock('@capacitor/splash-screen', () => ({ SplashScreen: { hide: phone.hide } }))
vi.mock('@capacitor/filesystem', () => ({ Filesystem: { rmdir: phone.rmdir, writeFile: phone.writeFile }, Directory: { Cache: 'CACHE' } }))
vi.mock('@capacitor/share', () => ({ Share: { share: phone.share } }))
vi.mock('@capgo/capacitor-printer', () => ({ Printer: { printWebView: phone.printWebView } }))

beforeEach(() => {
  phone.native = false
  vi.clearAllMocks()
})
afterEach(() => vi.restoreAllMocks())

describe('links that open the app', () => {
  it('opens only pages of our own website', () => {
    const site = 'https://app.example.com'
    expect(pathOfLink('https://app.example.com/connect/AB12CD34', site)).toBe('/connect/AB12CD34')
    expect(pathOfLink('https://app.example.com/verify-email?code=1#x', site)).toBe('/verify-email?code=1#x')
    expect(pathOfLink('https://app.example.com//evil.example/x', site)).toBe('/evil.example/x')
    expect(pathOfLink('https://evil.example/connect/AB12CD34', site)).toBeNull()
    expect(pathOfLink('http://app.example.com/connect/AB12CD34', site)).toBeNull()
    expect(pathOfLink('javascript:alert(1)', site)).toBeNull()
    expect(pathOfLink('https://app.example.com/', '')).toBeNull()
    expect(pathOfLink('nonsense', site)).toBeNull()
  })
})

describe('in the phone app', () => {
  beforeEach(() => {
    phone.native = true
  })

  it('goes back one page, and leaves the app on the first one', async () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined)
    await startPhoneApp()
    phone.listeners.backButton({ canGoBack: true } as never)
    expect(back).toHaveBeenCalledOnce()
    expect(phone.minimizeApp).not.toHaveBeenCalled()
    phone.listeners.backButton({ canGoBack: false } as never)
    expect(back).toHaveBeenCalledOnce()
    expect(phone.minimizeApp).toHaveBeenCalledOnce()
  })

  it('removes files that were shared earlier when it starts', async () => {
    await startPhoneApp()
    expect(phone.hide).toHaveBeenCalled()
    expect(phone.rmdir).toHaveBeenCalledWith({ path: 'shared', directory: 'CACHE', recursive: true })
  })

  it('offers a file to other apps instead of downloading it', async () => {
    await saveFile(new Blob(['₹12,000']), 'salary.csv')
    const { path, data } = phone.writeFile.mock.calls[0][0]
    expect(path).toBe('shared/salary.csv')
    expect(new TextDecoder().decode(Uint8Array.from(atob(data), (char) => char.charCodeAt(0)))).toBe('₹12,000')
    expect(phone.share).toHaveBeenCalledWith({ files: ['file:///cache/shared/salary.csv'] })
  })

  it('takes closing the share list as an answer, but reports real problems', async () => {
    phone.share.mockRejectedValueOnce(new Error('Share canceled'))
    await expect(saveFile(new Blob(['a']), 'a.csv')).resolves.toBeUndefined()
    phone.share.mockRejectedValueOnce(new Error('No app can open this'))
    await expect(saveFile(new Blob(['a']), 'a.csv')).rejects.toThrow('No app')
  })

  it("prints with the phone's own printing", async () => {
    const browserPrint = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    await printPage()
    expect(phone.printWebView).toHaveBeenCalled()
    expect(browserPrint).not.toHaveBeenCalled()
  })

  it('does not offer to install itself', () => {
    const { container } = renderWithProviders(<InstallApp />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('on the website', () => {
  it("prints with the browser's printing", async () => {
    const browserPrint = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    await printPage()
    expect(browserPrint).toHaveBeenCalled()
    expect(phone.printWebView).not.toHaveBeenCalled()
  })

  it('offers to install the app only when the browser can', async () => {
    startInstallable()
    renderWithProviders(<InstallApp />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()

    const prompt = vi.fn(async () => ({ outcome: 'dismissed' }))
    act(() => void window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt })))
    await userEvent.click(screen.getByRole('button', { name: 'Put BenefitShare on my phone' }))
    expect(prompt).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('explains it on iPhones, which have no button for it', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')
    renderWithProviders(<InstallApp />)
    expect(screen.getByText(/Add to Home Screen/)).toBeInTheDocument()
  })
})
