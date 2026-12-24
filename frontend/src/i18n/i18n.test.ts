import { describe, expect, it } from 'vitest'
import { loadLanguage } from '@/i18n'
import { en } from '@/i18n/en'
import { SUPPORTED_LANGUAGES } from '@/i18n/languages'

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('translations', () => {
  const english = Object.entries(en) as [string, string][]

  it.each(SUPPORTED_LANGUAGES.filter((l) => l.code !== 'en').map((l) => l.code))('%s has every sentence, with the same values in it', async (code) => {
    const other = (await loadLanguage(code)).words as Record<string, string>
    const problems = english.filter(([key, text]) => {
      const translated = other[key]
      return !translated?.trim() || placeholders(translated).join() !== placeholders(text).join()
    })
    expect(problems.map(([key]) => key)).toEqual([])
  })

  it('uses one name for the Household Code and for the product', () => {
    const all = english.map(([, text]) => text).join('\n')
    expect(all).not.toMatch(/connection code|invite code|home code|distributed hr|home workers/i)
  })
})
