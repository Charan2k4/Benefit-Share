import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { loadedLanguage, loadLanguage, LocalError, type TranslationKey } from '@/i18n'
import { en } from '@/i18n/en'
import { isSupportedLanguage, type LanguageCode } from '@/i18n/languages'
import { ApiError } from '@/services/apiClient'
import { rememberLanguage, storedLanguage } from '@/utils/language'

type Vars = Record<string, string | number>

interface I18nValue {
  language: LanguageCode
  /** False until the user picks a language: the first screen asks for it. */
  languageChosen: boolean
  setLanguage: (code: string) => void
  t: (key: TranslationKey, vars?: Vars) => string
  /** Translate a key that arrives as data (alert codes, validation messages). */
  tMaybe: (key: string, fallback?: string, vars?: Vars) => string
  /** The message for a failed request, in the user's language. */
  tError: (error: unknown) => string
}

const I18nContext = createContext<I18nValue | null>(null)

function interpolate(text: string, vars?: Vars) {
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? `{${name}}`))
}

export function I18nProvider({ children }: { children: ReactNode }) {
  // main.tsx has already downloaded the stored language. Without a connection the app starts in English.
  const [chosen, setChosen] = useState<LanguageCode | null>(() => {
    const stored = storedLanguage()
    return stored && !loadedLanguage(stored) ? 'en' : stored
  })
  const wanted = useRef(chosen)
  const language: LanguageCode = chosen ?? 'en'

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  const setLanguage = useCallback((code: string) => {
    if (!isSupportedLanguage(code)) return
    wanted.current = code
    rememberLanguage(code)
    if (loadedLanguage(code)) {
      setChosen(code)
      return
    }
    loadLanguage(code)
      // Somebody may have picked another language in the meantime.
      .then(() => wanted.current === code && setChosen(code))
      .catch(() => undefined) // No connection: the words stay as they are, the next start tries again.
  }, [])

  const value = useMemo<I18nValue>(() => {
    const current = loadedLanguage(language)
    const words = (current?.words ?? en) as Record<string, string>
    const lookup = (key: string): string | undefined => words[key] ?? (en as Record<string, string>)[key]
    const t: I18nValue['t'] = (key, vars) => interpolate(lookup(key) ?? key, vars)
    return {
      language,
      languageChosen: chosen !== null,
      setLanguage,
      t,
      tMaybe: (key, fallback, vars) => interpolate(lookup(key) ?? fallback ?? key, vars),
      tError: (error) => {
        if (error instanceof LocalError) return t(error.words)
        if (!(error instanceof ApiError)) return t('errors.generic')
        // The server writes its messages in English; other languages are looked up by code.
        return current?.apiErrors?.[error.code] ?? (language === 'en' ? error.message : t('errors.generic'))
      },
    }
  }, [chosen, language, setLanguage])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  const context = useContext(I18nContext)
  if (!context) throw new Error('useI18n must be used inside I18nProvider')
  return context
}
