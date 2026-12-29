/**
 * Printable documents for both parties of an employment. They render from
 * the API's letter/statement endpoints (which check that the viewer is the
 * worker or the employer) and are saved as PDF with the browser's print
 * dialog, so Hindi and every other script print correctly.
 */
import { ArrowLeft, Download, FileText, Printer } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Logo } from '@/components/Logo'
import { SignedInAs } from '@/components/SignedInAs'
import { Alert } from '@/components/ui/Alert'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { plainNumber } from '@/employment/schedule'
import { ScheduleText } from '@/employment/ScheduleText'
import { Amount, MoneyBreakdown } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { printPage } from '@/phone/phoneApp'
import { api } from '@/services/api'
import type { EmploymentLetter, RecordAnswers } from '@/types/api'
import { formatDate, formatMoney, formatMonth } from '@/utils/money'

interface DocumentShellProps {
  children: ReactNode
  actions?: ReactNode
  /** What can be done with the document. Stands above it and is not printed. */
  above?: ReactNode
}

function DocumentShell({ children, actions, above }: DocumentShellProps) {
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
      <SignedInAs className="mx-auto mb-3 max-w-3xl px-4" />
      {above && <div className="mx-auto mb-6 max-w-3xl space-y-3 px-4 print:hidden">{above}</div>}
      <article className="mx-auto max-w-3xl space-y-6 bg-white p-6 sm:p-10 print:max-w-none print:p-0">{children}</article>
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
        <h1 className="mt-3 text-2xl font-semibold">{title}</h1>
      </div>
      <div className="text-sm text-muted sm:text-right print:text-right">
        <p>{t('letter.reference', { reference })}</p>
        <p>{t('letter.generated', { date: formatDate(generatedAt, language) })}</p>
      </div>
    </header>
  )
}

/** Not created yet: the household checks the details and creates it, the worker asks for it. */
function LetterStep({ id, letter, isEmployer, onCreated }: { id: string; letter: EmploymentLetter; isEmployer: boolean; onCreated: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [asked, setAsked] = useState(false)
  const create = async () => {
    if (await run(() => api.createLetter(id))) onCreated()
  }
  const ask = async () => {
    if (await run(async () => (await api.askForLetter(id), true))) setAsked(true)
  }
  if (letter.is_current) return null
  if (letter.issued_at) {
    return (
      <>
        <StatusText tone="warning">{t('letter.outdated')}</StatusText>
        {isEmployer && (
          <ButtonLink to="?new=1" replace variant="secondary" icon={<FileText className="size-5" aria-hidden />}>
            {t('letter.createAgain')}
          </ButtonLink>
        )}
      </>
    )
  }
  const canCreate = isEmployer && letter.monthly_salary !== null
  return (
    <>
      {canCreate && (
        <>
          <p>{t('letter.createHint')}</p>
          <Button onClick={() => void create()} loading={busy} icon={<FileText className="size-5" aria-hidden />}>
            {t('letter.create')}
          </Button>
        </>
      )}
      {isEmployer && !canCreate && (
        <>
          <p>{t('letter.needsSalary')}</p>
          <ButtonLink to={`/employer/workers/${id}`}>{t('letter.toWorker')}</ButtonLink>
        </>
      )}
      {!isEmployer && !asked && (
        <Button onClick={() => void ask()} loading={busy}>
          {t('letter.ask')}
        </Button>
      )}
      {asked && <Alert tone="success">{t('letter.asked')}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
    </>
  )
}

function LetterView({ id, preview, onCreated }: { id: string; preview: boolean; onCreated: () => void }) {
  const { t, language } = useI18n()
  const { role } = useAuth()
  const { data, error, loading, reload } = useAsync(() => api.employmentLetter(id, preview))
  if (loading) return <Spinner />
  if (error || !data) return <div className="mx-auto max-w-3xl p-6"><LoadError error={error!} onRetry={reload} /></div>
  const place = [data.household_address, data.society_name, data.city].filter(Boolean).join(', ')
  const isEmployer = role === 'employer'
  return (
    <DocumentShell above={!data.is_current && <LetterStep id={id} letter={data} isEmployer={isEmployer} onCreated={preview ? onCreated : reload} />}>
      <DocHeader title={t('letter.title')} reference={data.reference} generatedAt={data.issued_at ?? data.generated_at} />
      {/* Printed as well: a preview must not look like the real letter. */}
      {!data.issued_at && <p className="border-2 border-terracotta-500 p-3 font-semibold">{t('letter.preview')}</p>}
      <p>{t('letter.intro')}</p>
      <section>
        <h2 className="mb-2 font-semibold">{t('letter.worker')}</h2>
        <dl>
          <Row label={t('fields.fullName')} value={data.worker_name} />
        </dl>
      </section>
      <section>
        <h2 className="mb-2 font-semibold">{t('letter.employer')}</h2>
        <dl>
          <Row label={t('fields.fullName')} value={data.employer_name} />
          {data.household_name && <Row label={t('fields.householdName')} value={data.household_name} />}
          {place && <Row label={t('fields.address')} value={place} />}
        </dl>
      </section>
      <section>
        <h2 className="mb-2 font-semibold">{t('letter.terms')}</h2>
        <dl>
          <Row label={t('employment.work')} value={data.work_description} />
          <Row label={t('employment.startDate')} value={formatDate(data.start_date, language)} />
          {data.end_date && <Row label={t('employment.endDate')} value={formatDate(data.end_date, language)} />}
          <Row label={t('employment.schedule')} value={<ScheduleText schedule={data.schedule} text={data.work_schedule} />} />
          <Row label={t('employment.salaryDay')} value={data.payment_day ? t('employment.paymentDayValue', { day: data.payment_day }) : '—'} />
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

const ANSWER = { pending: 'agreement.waiting', acknowledged: 'agreement.confirmed', disputed: 'agreement.disputed' } as const

/** Whether the worker confirmed a record. A payment only the household wrote down must not look received. */
function AnswerText({ record }: { record: RecordAnswers }) {
  const { t, language } = useI18n()
  return (
    <>
      {t(ANSWER[record.worker_status])}
      {record.worker_amount !== null && <span className="block">{t('respond.theirAmount.employer', { amount: formatMoney(record.worker_amount, language) })}</span>}
    </>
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
        <h2 className="mb-2 font-semibold">{t('statement.summary')}</h2>
        {!data.summary.salary_set && <p className="mb-2 text-sm font-medium">{t('money.salaryNotSet')}</p>}
        <MoneyBreakdown figures={data.summary} />
        <dl className="mt-3">
          <Row label={t('money.advanceBalance')} value={<Amount value={data.advance_balance} />} />
          <Row label={t('statement.totalOutstanding')} value={<Amount value={data.total_outstanding_all_months} />} />
        </dl>
      </section>
      <section>
        <h2 className="mb-2 font-semibold">{t('statement.transactions')}</h2>
        {data.transactions.length === 0 ? (
          <p className="text-sm text-muted">{t('statement.noTransactions')}</p>
        ) : (
          // Rows instead of a table: they fit on a phone, and on paper nothing is cut off.
          <ul className="divide-y divide-sand-200 border-y border-sand-300">
            {data.transactions.map((txn) => {
              const cancelled = Boolean(txn.voided_at)
              const note = cancelled ? t('txn.voidedReason', { reason: txn.void_reason ?? '' }) : [txn.reason, txn.notes].filter(Boolean).join(' · ')
              return (
                <li key={txn.id} className="flex items-start justify-between gap-4 py-2 text-sm">
                  <div className="min-w-0">
                    <p className={cancelled ? 'text-muted line-through' : 'font-semibold'}>
                      {t(`txn.${txn.transaction_type}`)}
                      {txn.payment_method && ` (${t(`method.${txn.payment_method}`)})`}
                      {txn.hours && ` (${t('txn.hoursTimesRate', { hours: plainNumber(txn.hours), rate: formatMoney(txn.hourly_rate, language) })})`}
                    </p>
                    <p>
                      {formatDate(txn.transaction_date, language)}
                      {!cancelled && (
                        <>
                          {' · '}
                          <AnswerText record={txn} />
                        </>
                      )}
                    </p>
                    {note && <p className="text-muted">{note}</p>}
                  </div>
                  <Amount value={txn.amount} className={cancelled ? 'whitespace-nowrap text-muted line-through' : 'whitespace-nowrap font-semibold'} />
                </li>
              )
            })}
          </ul>
        )}
      </section>
      {data.advances_given.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">{t('statement.advancesGiven')}</h2>
          <dl>
            {data.advances_given.map((advance) => (
              <Row
                key={advance.id}
                label={formatDate(advance.given_on, language)}
                value={
                  <>
                    <Amount value={advance.amount} /> (<AnswerText record={advance} />)
                  </>
                }
              />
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
  const [params, setParams] = useSearchParams()
  const preview = params.has('new')
  return <LetterView key={`${id}-${preview}`} id={id} preview={preview} onCreated={() => setParams({}, { replace: true })} />
}

export function SalaryStatementPage() {
  const { id = '', month = '' } = useParams()
  return <StatementView key={`${id}-${month}`} id={id} month={month} />
}
