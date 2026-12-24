/**
 * Printable documents for both parties of an employment. They render from
 * the API's letter/statement endpoints (which check that the viewer is the
 * worker or the employer) and are saved as PDF with the browser's print
 * dialog, so Hindi and every other script print correctly.
 */
import { ArrowLeft, Download, Printer } from 'lucide-react'
import type { ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Logo } from '@/components/Logo'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { plainNumber } from '@/employment/schedule'
import { ScheduleText } from '@/employment/ScheduleText'
import { Amount, MoneyBreakdown } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { printPage } from '@/phone/phoneApp'
import { api } from '@/services/api'
import { formatDate, formatMoney, formatMonth } from '@/utils/money'

function DocumentShell({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  return (
    <div className="min-h-dvh bg-sand-100 pb-6 pt-[calc(env(safe-area-inset-top)+1.5rem)] print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 print:hidden">
        <Button variant="ghost" onClick={() => navigate(-1)} icon={<ArrowLeft className="size-5" aria-hidden />}>
          {t('common.back')}
        </Button>
        <div className="flex flex-wrap gap-2">
          {actions}
          <Button onClick={() => void printPage()} icon={<Printer className="size-5" aria-hidden />}>
            {t('common.print')}
          </Button>
        </div>
      </div>
      <article className="mx-auto max-w-3xl space-y-6 bg-white p-6 shadow-sm sm:p-10 print:max-w-none print:p-0 print:shadow-none">{children}</article>
    </div>
  )
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(8rem,1fr)_2fr] gap-3 border-b border-sand-200 py-2 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  )
}

function DocHeader({ title, reference, generatedAt }: { title: string; reference: string; generatedAt: string }) {
  const { t, language } = useI18n()
  return (
    <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-ink pb-4">
      <div>
        <Logo />
        <h1 className="mt-3 text-2xl font-bold">{title}</h1>
      </div>
      <div className="text-right text-sm text-muted">
        <p>{t('letter.reference', { reference })}</p>
        <p>{t('letter.generated', { date: formatDate(generatedAt, language) })}</p>
      </div>
    </header>
  )
}

function LetterView({ id }: { id: string }) {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.employmentLetter(id))
  if (loading) return <Spinner />
  if (error || !data) return <div className="mx-auto max-w-3xl p-6"><LoadError error={error!} onRetry={reload} /></div>
  const place = [data.household_address, data.society_name, data.city].filter(Boolean).join(', ')
  return (
    <DocumentShell>
      <DocHeader title={t('letter.title')} reference={data.reference} generatedAt={data.generated_at} />
      <p>{t('letter.intro')}</p>
      <section>
        <h2 className="mb-2 font-bold">{t('letter.worker')}</h2>
        <dl>
          <Row label={t('fields.fullName')} value={data.worker_name} />
        </dl>
      </section>
      <section>
        <h2 className="mb-2 font-bold">{t('letter.employer')}</h2>
        <dl>
          <Row label={t('fields.fullName')} value={data.employer_name} />
          {data.household_name && <Row label={t('fields.householdName')} value={data.household_name} />}
          {place && <Row label={t('fields.address')} value={place} />}
        </dl>
      </section>
      <section>
        <h2 className="mb-2 font-bold">{t('letter.terms')}</h2>
        <dl>
          <Row label={t('employment.work')} value={data.work_description} />
          <Row label={t('employment.startDate')} value={formatDate(data.start_date, language)} />
          {data.end_date && <Row label={t('employment.endDate')} value={formatDate(data.end_date, language)} />}
          <Row label={t('employment.schedule')} value={<ScheduleText schedule={data.schedule} text={data.work_schedule} />} />
          <Row label={t('employment.paymentDay')} value={data.payment_day ? t('employment.paymentDayValue', { day: data.payment_day }) : '—'} />
          <Row
            label={t('employment.salary')}
            value={
              data.monthly_salary ? (
                <>
                  <Amount value={data.monthly_salary} />
                  {data.salary_effective_from && ` (${t('employment.fromMonth', { month: formatMonth(data.salary_effective_from, language) })})`}
                </>
              ) : (
                t('employment.notSet')
              )
            }
          />
          <Row label={t('letter.status')} value={t(`letter.${data.status === 'ended' ? 'ended' : 'active'}`)} />
        </dl>
      </section>
      <section className="space-y-1 text-sm">
        <p>{t('letter.employerConfirmed', { date: formatDate(data.employer_confirmed_at, language) })}</p>
        <p>
          {data.worker_acknowledged_at
            ? t('letter.workerAcknowledged', { date: formatDate(data.worker_acknowledged_at, language) })
            : t('letter.workerNotAcknowledged')}
        </p>
      </section>
      <p className="border-t border-sand-200 pt-4 text-xs text-muted">{t('letter.disclaimer')}</p>
    </DocumentShell>
  )
}

function StatementView({ id, month }: { id: string; month: string }) {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.salaryStatement(id, month))
  const download = useSubmit()
  if (loading) return <Spinner />
  if (error || !data) return <div className="mx-auto max-w-3xl p-6"><LoadError error={error!} onRetry={reload} /></div>

  return (
    <DocumentShell
      actions={
        <Button
          variant="secondary"
          loading={download.busy}
          onClick={() => void download.run(() => api.downloadStatementCsv(id, month))}
          icon={<Download className="size-5" aria-hidden />}
        >
          {t('common.downloadCsv')}
        </Button>
      }
    >
      {download.error && <Alert tone="error" className="print:hidden">{download.error}</Alert>}
      <DocHeader title={`${t('statement.title')} · ${formatMonth(data.month, language)}`} reference={data.reference} generatedAt={data.generated_at} />
      <dl>
        <Row label={t('letter.worker')} value={[data.worker_name, data.worker_phone].filter(Boolean).join(' · ')} />
        <Row label={t('letter.employer')} value={[data.household_name, data.employer_name].filter(Boolean).join(' · ')} />
        {data.household_address && <Row label={t('fields.address')} value={data.household_address} />}
        <Row label={t('employment.work')} value={`${data.work_description} (${t(`letter.${data.employment_status}`)})`} />
      </dl>
      <section>
        <h2 className="mb-2 font-bold">{t('statement.summary')}</h2>
        {!data.summary.salary_set && <p className="mb-2 text-sm font-medium">{t('money.salaryNotSet')}</p>}
        <MoneyBreakdown figures={data.summary} />
        <dl className="mt-3">
          <Row label={t('money.advanceBalance')} value={<Amount value={data.advance_balance} />} />
          <Row label={t('statement.totalOutstanding')} value={<Amount value={data.total_outstanding_all_months} />} />
        </dl>
      </section>
      <section>
        <h2 className="mb-2 font-bold">{t('statement.transactions')}</h2>
        {data.transactions.length === 0 ? (
          <p className="text-sm text-muted">{t('statement.noTransactions')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-ink">
                  <th className="py-2 pr-3">{t('salary.paymentDate')}</th>
                  <th className="py-2 pr-3">{t('salary.records')}</th>
                  <th className="py-2 pr-3 text-right">{t('salary.amount')}</th>
                  <th className="py-2">{t('common.notes')}</th>
                </tr>
              </thead>
              <tbody>
                {data.transactions.map((txn) => (
                  <tr key={txn.id} className={txn.voided_at ? 'border-b border-sand-200 text-muted line-through' : 'border-b border-sand-200'}>
                    <td className="py-2 pr-3">{formatDate(txn.transaction_date, language)}</td>
                    <td className="py-2 pr-3">
                      {t(`txn.${txn.transaction_type}`)}
                      {txn.payment_method && ` (${t(`method.${txn.payment_method}`)})`}
                      {txn.hours && ` (${t('txn.hoursTimesRate', { hours: plainNumber(txn.hours), rate: formatMoney(txn.hourly_rate, language) })})`}
                    </td>
                    <td className="py-2 pr-3 text-right">
                      <Amount value={txn.amount} />
                    </td>
                    <td className="py-2">
                      {txn.voided_at ? t('txn.voidedReason', { reason: txn.void_reason ?? '' }) : [txn.reason, txn.notes].filter(Boolean).join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {data.advances_given.length > 0 && (
        <section>
          <h2 className="mb-2 font-bold">{t('statement.advancesGiven')}</h2>
          <dl>
            {data.advances_given.map((advance) => (
              <Row key={advance.id} label={formatDate(advance.given_on, language)} value={<Amount value={advance.amount} />} />
            ))}
          </dl>
        </section>
      )}
      <p className="text-xs text-muted">{t('money.formula')}</p>
      <p className="border-t border-sand-200 pt-4 text-xs text-muted">{t('letter.disclaimer')}</p>
    </DocumentShell>
  )
}

export function EmploymentLetterPage() {
  const { id = '' } = useParams()
  return <LetterView key={id} id={id} />
}

export function SalaryStatementPage() {
  const { id = '', month = '' } = useParams()
  return <StatementView key={`${id}-${month}`} id={id} month={month} />
}
