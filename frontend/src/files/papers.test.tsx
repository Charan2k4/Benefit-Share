/** Copies of papers: straight into the private storage, shared with one person, and the login of the phone app. */
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PaperCopiesPage } from '@/files/PaperCopiesPage'
import { secureSession } from '@/phone/secureSession'
import { openPaperCopy, removePaperCopy, savePaperCopy } from '@/services/paperFiles'
import { renderWithProviders, signedInAs } from '@/test/render'
import type { FilesHome } from '@/types/api'

const api = vi.hoisted(() => ({ health: vi.fn(), files: vi.fn(), addFile: vi.fn(), openFile: vi.fn(), removeFile: vi.fn(), shareFile: vi.fn(), stopFileShare: vi.fn() }))
const bucket = vi.hoisted(() => ({ upload: vi.fn(), download: vi.fn(), remove: vi.fn() }))
const from = vi.hoisted(() => vi.fn())
const keychain = vi.hoisted(() => ({ setDefaultKeychainAccess: vi.fn(), getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() }))
vi.mock('@/services/api', () => ({ api }))
vi.mock('@/services/supabaseClient', () => ({ supabase: { storage: { from } } }))
vi.mock('@aparajita/capacitor-secure-storage', () => ({ SecureStorage: keychain, KeychainAccess: { whenUnlockedThisDeviceOnly: 2 } }))

const pdf = (bytes = 10) => new File([new Uint8Array(bytes)], 'my card.pdf', { type: 'application/pdf' })
const home: FilesHome = {
  files: [{ id: 'file-1', kind: 'ration_card', mime_type: 'application/pdf', size_bytes: 10, created_at: '2026-12-20T06:00:00Z', shares: [] }],
  readers: [{ name: 'Kumar family', reason: 'household', match_id: null, recipient_id: 'aid-1' }],
}

beforeEach(() => {
  vi.resetAllMocks()
  from.mockReturnValue(bucket)
  api.health.mockResolvedValue({ status: 'ok' })
  api.files.mockResolvedValue(home)
  bucket.remove.mockResolvedValue({ error: null })
})

describe('saving a copy', () => {
  it('uses the own folder and a name that says nothing', async () => {
    bucket.upload.mockResolvedValue({ error: null })
    api.addFile.mockResolvedValue(home)
    await savePaperCopy('worker-1', 'ration_card', pdf())
    expect(from).toHaveBeenCalledWith('worker-files')
    const [path, , options] = bucket.upload.mock.calls[0]
    expect(path).toMatch(/^worker-1\/[0-9a-f-]{36}\.pdf$/)
    expect(options).toEqual({ contentType: 'application/pdf', upsert: false })
    expect(api.addFile).toHaveBeenCalledWith({ path, kind: 'ration_card' })
  })

  it('takes the file away again when the server does not accept it', async () => {
    bucket.upload.mockResolvedValue({ error: null })
    api.addFile.mockRejectedValue(new Error('no'))
    await expect(savePaperCopy('worker-1', 'pan', pdf())).rejects.toThrow('no')
    expect(bucket.remove).toHaveBeenCalledWith([bucket.upload.mock.calls[0][0]])
  })

  it('refuses other kinds of files and large ones, and adds nothing when the upload fails', async () => {
    await expect(savePaperCopy('worker-1', 'pan', new File(['x'], 'a.html', { type: 'text/html' }))).rejects.toMatchObject({ message: 'files.wrongType' })
    await expect(savePaperCopy('worker-1', 'pan', pdf(5 * 1024 * 1024 + 1))).rejects.toMatchObject({ message: 'files.tooLarge' })
    expect(bucket.upload).not.toHaveBeenCalled()
    bucket.upload.mockResolvedValue({ error: { message: 'Bucket not found' } })
    await expect(savePaperCopy('worker-1', 'pan', pdf())).rejects.toMatchObject({ message: 'files.notAvailable' })
    expect(api.addFile).not.toHaveBeenCalled()
  })

  it('asks the backend before it opens or deletes anything', async () => {
    api.openFile.mockRejectedValue(new Error('not shared any more'))
    await expect(openPaperCopy('file-1')).rejects.toThrow('not shared any more')
    await expect(removePaperCopy('file-1')).rejects.toThrow('not shared any more')
    expect(bucket.download).not.toHaveBeenCalled()
    expect(bucket.remove).not.toHaveBeenCalled()
  })
})

describe('the page', () => {
  it('shares one copy with one person after saying what that means', async () => {
    const user = userEvent.setup()
    const share = { id: 'share-1', name: 'Kumar family', created_at: '2026-12-21T06:00:00Z', revoked_at: null, last_opened_at: null }
    api.shareFile.mockResolvedValue({ ...home, files: [{ ...home.files[0], shares: [share] }] })
    api.stopFileShare.mockResolvedValue({ ...home, files: [{ ...home.files[0], shares: [{ ...share, revoked_at: '2026-12-22T06:00:00Z' }] }] })
    renderWithProviders(<PaperCopiesPage />, { auth: signedInAs('worker') })
    await user.click(await screen.findByRole('button', { name: 'Share this copy' }))
    expect(screen.getByRole('button', { name: 'Yes, share it' })).toBeDisabled()
    await user.click(screen.getByText('Kumar family, helps you with money'))
    expect(screen.getByText('Kumar family can open this copy until you stop it.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Yes, share it' }))
    expect(await screen.findByText('Kumar family can open it')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Stop sharing' }))
    expect(await screen.findByText('Kumar family could open it until 22 Dec 2026')).toBeInTheDocument()
    expect(api.stopFileShare).toHaveBeenCalledWith('file-1', 'share-1')
  })

  it('says how to cover an Aadhaar card before the photo, and that nothing was added after a problem', async () => {
    const user = userEvent.setup()
    api.files.mockResolvedValue({ files: [], readers: [] })
    bucket.upload.mockResolvedValue({ error: { message: 'timeout' } })
    renderWithProviders(<PaperCopiesPage />, { auth: signedInAs('worker') })
    await user.click(await screen.findByRole('button', { name: 'Add a copy' }))
    await user.selectOptions(screen.getByLabelText('Which paper is it?'), 'aadhaar')
    expect(screen.getByText(/cover the first 8 numbers/)).toBeInTheDocument()
    await user.upload(screen.getByLabelText('Take a photo or choose a file'), pdf())
    expect(await screen.findByText('The copy could not be saved. Nothing was added. Please try again.')).toBeInTheDocument()
  })
})

it('keeps the login of the phone app in the Keychain or Keystore of this phone only', async () => {
  keychain.getItem.mockResolvedValue('session')
  expect(await secureSession.getItem('login')).toBe('session')
  await secureSession.setItem('login', 'new')
  await secureSession.removeItem('login')
  await waitFor(() => expect(keychain.setDefaultKeychainAccess).toHaveBeenCalledWith(2))
  expect(keychain.setItem).toHaveBeenCalledWith('login', 'new')
  expect(keychain.removeItem).toHaveBeenCalledWith('login')
  expect(localStorage.getItem('login')).toBeNull()
})
