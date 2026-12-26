import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import type { Passport, PassportJob } from '@/types/api'
import { formatDate, formatMoney } from '@/utils/money'

function Job({ job }: { job: PassportJob }) {
  const { t, language } = useI18n()
  const start = formatDate(job.start_date, language)
  return (
    <li className="space-y-1 py-4">
      <p className="text-lg font-semibold">{job.work_description}</p>
      <p>{[job.household, job.city].filter(Boolean).join(', ')}</p>
      <p>{job.end_date ? t('passport.fromTo', { start, end: formatDate(job.end_date, language) }) : t('passport.since', { date: start })}</p>
      {job.monthly_salary && <p>{t('passport.salary', { amount: formatMoney(job.monthly_salary, language) })}</p>}
      {job.days_confirmed !== null && job.days_confirmed > 0 && <p>{t('passport.daysConfirmed', { count: job.days_confirmed })}</p>}
      {/* What only one side entered is never shown as confirmed. */}
      <StatusText tone={job.state === 'confirmed' ? 'success' : 'neutral'}>
        {job.state === 'confirmed' ? t('agreement.confirmed') : `${t(`agreement.entered.${job.entered_by}`)} · ${t(`agreement.${job.state}`)}`}
      </StatusText>
      {(job.confirmed_on || job.reference) && (
        <p className="text-sm text-muted">
          {job.confirmed_on && t('passport.confirmed', { date: formatDate(job.confirmed_on, language) })}{' '}
          {job.reference && t('passport.reference', { reference: job.reference })}
        </p>
      )}
    </li>
  )
}

/** The passport as a new household sees it. The worker's preview looks exactly the same. */
export function PassportView({ passport }: { passport: Passport }) {
  const { t, language } = useI18n()
  return (
    <article className="rounded-lg border border-sand-200 bg-white p-5 sm:p-6">
      <h2 className="text-2xl font-semibold">{passport.worker_name}</h2>
      {passport.location && <p>{passport.location}</p>}
      {passport.about && <p className="mt-2 whitespace-pre-line">{passport.about}</p>}
      <p className="mt-3 text-sm text-muted">
        {passport.phone_verified && `${t('passport.phoneChecked')} `}
        {t('passport.member', { date: formatDate(passport.member_since, language) })}
      </p>
      {passport.jobs.length > 0 && (
        <>
          <h3 className="mt-5 text-xl font-semibold">{t('passport.work')}</h3>
          {passport.months_of_work > 0 && <p className="mt-1">{t('passport.months', { count: passport.months_of_work })}</p>}
          <ul className="mt-2 divide-y divide-sand-200 border-t border-sand-200">
            {passport.jobs.map((job) => (
              <Job key={job.id} job={job} />
            ))}
          </ul>
        </>
      )}
    </article>
  )
}
