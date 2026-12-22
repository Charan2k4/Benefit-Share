import { Languages } from 'lucide-react'
import { useId } from 'react'
import { useI18n } from '@/contexts/I18nContext'
import { SUPPORTED_LANGUAGES } from '@/i18n/languages'

/** Changes the display language for this browser. Saved profile language is set on the profile page. */
export function LanguageSwitcher() {
  const { language, setLanguage, t } = useI18n()
  const id = useId()
  return (
    <div className="flex items-center gap-1.5">
      <Languages className="size-5 text-muted" aria-hidden />
      <label htmlFor={id} className="sr-only">
        {t('common.language')}
      </label>
      <select
        id={id}
        value={language}
        onChange={(event) => setLanguage(event.target.value)}
        className="min-h-10 rounded-lg border border-sand-300 bg-white px-2 text-sm"
      >
        {SUPPORTED_LANGUAGES.map((option) => (
          <option key={option.code} value={option.code}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  )
}
