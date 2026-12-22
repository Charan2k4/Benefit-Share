import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { dictionaries, type TranslationKey } from '@/i18n'
import { isSupportedLanguage, type LanguageCode } from '@/i18n/languages'

const STORAGE_KEY = 'dhr.language' // a display preference only

type Vars = Record<string, string | number>

interface I18nValue {
  language: LanguageCode
  setLanguage: (code: string) => void
  t: (key: TranslationKey, vars?: Vars) => string
  /** Translate a key that arrives as data (alert codes, validation messages). */
  tMaybe: (key: string, fallback?: string, vars?: Vars) => string
}

const I18nContext = createContext<I18nValue | null>(null)

function initialLanguage(): LanguageCode {
  const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
  return isSupportedLanguage(stored) ? stored : 'en'
}

function interpolate(text: string, vars?: Vars) {
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? `{${name}}`))
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<LanguageCode>(initialLanguage)

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  const setLanguage = useCallback((code: string) => {
    if (!isSupportedLanguage(code)) return
    setLanguageState(code)
    localStorage.setItem(STORAGE_KEY, code)
  }, [])

  const value = useMemo<I18nValue>(() => {
    const dictionary = dictionaries[language]
    const lookup = (key: string): string | undefined =>
      (dictionary as Record<string, string>)[key] ?? (dictionaries.en as Record<string, string>)[key]
    return {
      language,
      setLanguage,
      t: (key, vars) => interpolate(lookup(key) ?? key, vars),
      tMaybe: (key, fallback, vars) => interpolate(lookup(key) ?? fallback ?? key, vars),
    }
  }, [language, setLanguage])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  const context = useContext(I18nContext)
  if (!context) throw new Error('useI18n must be used inside I18nProvider')
  return context
}
