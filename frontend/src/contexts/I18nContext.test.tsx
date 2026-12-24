import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'

const words = vi.hoisted(() => ({ ready: false, load: vi.fn() }))
vi.mock('@/i18n', async () => {
  const { en } = await import('@/i18n/en')
  const { hi } = await import('@/i18n/hi')
  const loaded = (code: string) => (code === 'en' ? { words: en } : words.ready ? { words: hi } : null)
  return { loadedLanguage: loaded, loadLanguage: words.load }
})

import { useI18n } from '@/contexts/I18nContext'
import { renderWithProviders } from '@/test/render'

function Page() {
  const { t, setLanguage } = useI18n()
  return <button onClick={() => setLanguage('hi')}>{t('common.save')}</button>
}

beforeEach(() => {
  words.ready = false
  words.load.mockReset()
})

it('downloads a language when it is chosen', async () => {
  words.load.mockImplementation(async () => {
    words.ready = true
  })
  renderWithProviders(<Page />)
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('button', { name: 'सेव करें' })).toBeInTheDocument()
  expect(localStorage.getItem('benefitshare.language')).toBe('hi')
})

it('keeps working in the old language without a connection', async () => {
  words.load.mockRejectedValue(new TypeError('Failed to fetch'))
  renderWithProviders(<Page />)
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument()
  expect(localStorage.getItem('benefitshare.language')).toBe('hi') // the next start tries again
})
