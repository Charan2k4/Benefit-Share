import type { ReactNode } from 'react'
import { Logo } from '@/components/Logo'
import { useI18n } from '@/contexts/I18nContext'
import { SUPPORTED_LANGUAGES } from '@/i18n/languages'

/** The very first screen. Every language introduces itself in its own script. */
export function ChooseLanguagePage() {
  const { setLanguage } = useI18n()
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-8 px-5 py-10">
      <Logo />
      <h1 className="space-y-1">
        {SUPPORTED_LANGUAGES.map((language) => (
          <span key={language.code} lang={language.code} className="block text-2xl font-semibold">
            {language.prompt}
          </span>
        ))}
      </h1>
      <div className="space-y-4">
        {SUPPORTED_LANGUAGES.map((language) => (
          <button
            key={language.code}
            type="button"
            lang={language.code}
            onClick={() => setLanguage(language.code)}
            className="flex min-h-20 w-full items-center justify-center rounded-lg border-2 border-brand-700 bg-white px-6 text-2xl font-semibold text-brand-800 hover:bg-brand-50 active:bg-brand-100"
          >
            {language.label}
          </button>
        ))}
      </div>
    </main>
  )
}

/** Asks for the language once, before any public page. It can be changed later. */
export function LanguageGate({ children }: { children: ReactNode }) {
  const { languageChosen } = useI18n()
  return languageChosen ? <>{children}</> : <ChooseLanguagePage />
}
