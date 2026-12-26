import { Link } from 'react-router-dom'
import { useI18n } from '@/contexts/I18nContext'

const link = 'inline-flex min-h-12 items-center font-semibold text-brand-700 underline underline-offset-4'

/** Links to both texts. They open in their own tab, so nothing typed into a form is lost. */
export function LegalLinks() {
  const { t } = useI18n()
  return (
    <p className="flex flex-wrap gap-x-6">
      <Link to="/terms" target="_blank" className={link}>
        {t('legal.terms')}
      </Link>
      <Link to="/privacy" target="_blank" className={link}>
        {t('legal.privacy')}
      </Link>
    </p>
  )
}

/** The tick box in front of every new account. It is never ticked in advance. */
export function AgreeToTerms({ checked, onChange, missing }: { checked: boolean; onChange: (on: boolean) => void; missing: boolean }) {
  const { t } = useI18n()
  return (
    <div>
      <LegalLinks />
      <label className="flex min-h-12 items-start gap-3 py-1">
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 size-6 shrink-0 accent-brand-700" />
        <span>{t('terms.agree')}</span>
      </label>
      {missing && !checked && (
        <p role="alert" className="text-sm font-medium text-danger-700">
          {t('terms.agreeFirst')}
        </p>
      )}
    </div>
  )
}
