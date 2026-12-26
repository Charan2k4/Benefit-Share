import { FileText } from 'lucide-react'
import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button, ButtonLink } from '@/components/ui/Button'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { MonthSelect } from '@/employment/ui'
import type { JobProps } from '@/employment/WorkDetails'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import { employmentMonths, formatDate, toMonthParam } from '@/utils/money'

const icon = <FileText className="size-5" aria-hidden />

/** The employment letter: created by the household, asked for by the worker. */
export function LetterPart({ employment }: Pick<JobProps, 'employment'>) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const [asked, setAsked] = useState(false)
  const isEmployer = employment.viewer_role === 'employer'
  const page = `/documents/employment/${employment.id}/letter`
  const exists = employment.letter_issued_at !== null
  const complete = exists && employment.letter_is_current

  const ask = async () => {
    if (await run(async () => (await api.askForLetter(employment.id), true))) setAsked(true)
  }

  return (
    <div className="space-y-3">
      <StatusText tone={complete ? 'success' : exists ? 'warning' : 'neutral'}>
        {exists ? t('letter.created', { date: formatDate(employment.letter_issued_at, language) }) : t('letter.notYet')}
        {exists && !complete && ` · ${t('letter.outdated')}`}
      </StatusText>
      <div className="flex flex-wrap gap-3">
        {exists && (
          <ButtonLink to={page} variant="secondary" icon={icon}>
            {t('letter.open')}
          </ButtonLink>
        )}
        {!complete &&
          (isEmployer ? (
            <ButtonLink to={`${page}?new=1`} variant="secondary" icon={icon}>
              {t(exists ? 'letter.createAgain' : 'letter.create')}
            </ButtonLink>
          ) : (
            !asked && (
              <Button variant="secondary" onClick={() => void ask()} loading={busy}>
                {t('letter.ask')}
              </Button>
            )
          ))}
      </div>
      {asked && <Alert tone="success">{t('letter.asked')}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  )
}

/** Letter and monthly statements. Each opens as a page to print or save. */
export function Documents({ employment }: Pick<JobProps, 'employment'>) {
  const { t } = useI18n()
  const months = employmentMonths(employment.start_date, employment.end_date)
  const [month, setMonth] = useState(months[0] ?? toMonthParam(employment.start_date))
  return (
    <div className="space-y-5">
      <LetterPart employment={employment} />
      <div className="flex flex-wrap items-end gap-3 border-t border-sand-300 pt-5">
        <MonthSelect label={t('employment.statement')} value={month} months={months} onChange={setMonth} />
        <ButtonLink to={`/documents/employment/${employment.id}/statement/${month}`} variant="secondary">
          {t('employment.openStatement')}
        </ButtonLink>
      </div>
    </div>
  )
}
