import { ArrowLeft } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import type { LanguageCode } from '@/i18n/languages'
import { AuthLayout } from '@/layouts/AuthLayout'
import type { LegalTexts } from '@/legal/en'
import { env } from '@/utils/env'
import { formatMonth } from '@/utils/money'

/** The month of TERMS_VERSION in backend/app/core/constants.py. */
export const LEGAL_VERSION = '2026-12'

const loaders: Record<LanguageCode, () => Promise<{ legal: LegalTexts }>> = {
  en: () => import('@/legal/en'),
  hi: () => import('@/legal/hi'),
}

/** /privacy and /terms: open to everybody, also without an account. */
export function LegalPage({ page }: { page: 'privacy' | 'terms' }) {
  const { language } = useI18n()
  return <LegalText key={`${page}-${language}`} page={page} />
}

function LegalText({ page }: { page: 'privacy' | 'terms' }) {
  const { t, language } = useI18n()
  const navigate = useNavigate()
  const { data, error, reload } = useAsync(loaders[language])
  const { operator } = env
  const gap = (what: string) => t('legal.missing', { what })
  const values: Record<string, string> = {
    operator: operator.name || gap(t('legal.operatorName')),
    address: operator.address || gap(t('legal.operatorAddress')),
    grievanceName: operator.grievanceName || gap(t('legal.grievanceName')),
    grievanceContact: operator.grievanceContact || gap(t('legal.grievanceContact')),
  }
  const fill = (text: string) => text.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? name)
  const complete = Object.values(operator).every(Boolean)

  return (
    <AuthLayout title={t(`legal.${page}`)} subtitle={t('legal.version', { date: formatMonth(LEGAL_VERSION, language) })}>
      <button type="button" onClick={() => navigate(-1)} className="-mt-3 mb-3 inline-flex min-h-12 items-center gap-1.5 font-semibold text-brand-700">
        <ArrowLeft className="size-5" aria-hidden />
        {t('common.back')}
      </button>
      {!complete && <Alert tone="warning" className="mb-6">{t('legal.incomplete')}</Alert>}
      {error ? (
        <LoadError error={error} onRetry={reload} />
      ) : !data ? (
        <Spinner />
      ) : (
        <div className="space-y-7">
          {data.legal[page].map((section) => (
            <section key={section.title} className="space-y-2">
              <h2 className="text-xl font-semibold">{section.title}</h2>
              {section.text?.map((text) => <p key={text}>{fill(text)}</p>)}
              {section.points && (
                <ul className="list-disc space-y-1.5 pl-5">
                  {section.points.map((point) => (
                    <li key={point}>{fill(point)}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </AuthLayout>
  )
}
