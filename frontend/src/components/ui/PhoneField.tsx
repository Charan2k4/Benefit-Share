import { useId, useMemo } from 'react'
import { useI18n } from '@/contexts/I18nContext'
import { cn } from '@/utils/cn'
import { localeFor } from '@/utils/money'
import { COUNTRIES } from '@/utils/phone'

export interface PhoneValue {
  code: string
  number: string
}

interface PhoneFieldProps {
  label: string
  hint?: string
  error?: string
  value: PhoneValue
  onChange: (value: PhoneValue) => void
  autoFocus?: boolean
}

const control =
  'min-h-14 rounded-lg border bg-white text-lg text-ink focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200'

/** Country code and mobile number, side by side. India is chosen to begin with. */
export function PhoneField({ label, hint, error, value, onChange, autoFocus }: PhoneFieldProps) {
  const { t, language } = useI18n()
  const id = useId()
  const names = useMemo(() => {
    const regions = new Intl.DisplayNames([localeFor(language)], { type: 'region' })
    return new Map(COUNTRIES.map((country) => [country.code, regions.of(country.region) ?? country.region]))
  }, [language])
  const border = error ? 'border-danger-600' : 'border-edge'

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block font-semibold text-ink">
        {label}
      </label>
      <div className="flex gap-2">
        <select
          aria-label={t('phone.country')}
          value={value.code}
          onChange={(event) => onChange({ ...value, code: event.target.value })}
          className={cn(control, 'w-32 shrink-0 px-2 text-base', border)}
        >
          {COUNTRIES.map((country) => (
            <option key={country.region} value={country.code}>
              {country.code} {names.get(country.code)}
            </option>
          ))}
        </select>
        <input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          autoFocus={autoFocus}
          maxLength={20}
          value={value.number}
          onChange={(event) => onChange({ ...value, number: event.target.value })}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          className={cn(control, 'w-full min-w-0 px-4 tracking-wide', border)}
        />
      </div>
      {hint && !error && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm font-medium text-danger-700">
          {error}
        </p>
      )}
    </div>
  )
}
