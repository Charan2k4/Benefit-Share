import { en, type TranslationKey } from './en'
import type { LanguageCode } from './languages'

export type { TranslationKey }

/** A problem the app itself found, with the sentence to show. Problems the server finds are an ApiError. */
export class LocalError extends Error {
  constructor(readonly words: TranslationKey) {
    super(words)
    this.name = 'LocalError'
  }
}

interface Language {
  words: Partial<Record<TranslationKey, string>>
  /**
   * Server errors by code. The API answers in English, so English needs no
   * list; a code without a translation shows the general error message.
   */
  apiErrors?: Record<string, string>
}

/** English comes with the app, because it fills gaps. A phone downloads only the other language it needs. */
const loaders: Record<Exclude<LanguageCode, 'en'>, () => Promise<Language>> = {
  hi: async () => {
    const [{ hi }, { hiApiErrors }] = await Promise.all([import('./hi'), import('./hi/apiErrors')])
    return { words: hi, apiErrors: hiApiErrors }
  },
}

const loaded: Partial<Record<LanguageCode, Language>> & { en: Language } = { en: { words: en } }

/** Null: not downloaded yet. */
export const loadedLanguage = (code: LanguageCode): Language | null => loaded[code] ?? null

export async function loadLanguage(code: LanguageCode): Promise<Language> {
  const language = loaded[code] ?? (code === 'en' ? loaded.en : await loaders[code]())
  loaded[code] = language
  return language
}
