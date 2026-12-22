/**
 * Languages the interface is translated into. To add one: create a dictionary
 * file next to en.ts, register it in i18n/index.ts, and add it here. The
 * backend already accepts te, ta, kn, mr and bn for preferred_language.
 */
export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
] as const

export type LanguageCode = (typeof SUPPORTED_LANGUAGES)[number]['code']

export const languageOptions = SUPPORTED_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))

export const isSupportedLanguage = (code: string | null | undefined): code is LanguageCode =>
  SUPPORTED_LANGUAGES.some((language) => language.code === code)
