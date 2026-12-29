import { Languages } from 'lucide-react'
import { useId } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { SUPPORTED_LANGUAGES } from '@/i18n/languages'
import { api } from '@/services/api'

/**
 * Changes the language everywhere, at once. For signed-in users the choice is
 * also saved in their profile, so it follows them to other phones.
 */
export function LanguageSwitcher() {
  const { language, setLanguage, t } = useI18n()
  const { profile, setProfile } = useAuth()
  const id = useId()

  const change = (code: string) => {
    setLanguage(code)
    if (!profile || profile.preferred_language === code) return
    api
      .updateAccount({ preferred_language: code })
      .then(setProfile)
      .catch(() => undefined) // The screen already changed; the profile is updated on the next change.
  }

  return (
    <div className="relative flex items-center text-brand-700">
      <Languages className="pointer-events-none absolute left-1 size-5" aria-hidden />
      <label htmlFor={id} className="sr-only">
        {t('common.language')}
      </label>
      <select
        id={id}
        value={language}
        onChange={(event) => change(event.target.value)}
        className="min-h-12 max-w-32 cursor-pointer rounded-lg border-0 bg-transparent pl-8 pr-1 text-sm font-medium hover:bg-sand-100"
      >
        {SUPPORTED_LANGUAGES.map((option) => (
          <option key={option.code} value={option.code} lang={option.code}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  )
}
