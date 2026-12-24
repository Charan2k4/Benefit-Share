import { isSupportedLanguage, type LanguageCode } from '@/i18n/languages'

const STORAGE_KEY = 'benefitshare.language' // a display preference only
const OLD_STORAGE_KEY = 'dhr.language' // name used before the product was called BenefitShare

/** Null: the user has not picked a language yet. */
export function storedLanguage(): LanguageCode | null {
  if (typeof localStorage === 'undefined') return null
  const stored = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(OLD_STORAGE_KEY)
  return isSupportedLanguage(stored) ? stored : null
}

export const rememberLanguage = (code: LanguageCode) => localStorage.setItem(STORAGE_KEY, code)
