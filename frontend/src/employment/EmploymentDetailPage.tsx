/**
 * One employment, seen by either side (the API decides who may open it and
 * reports `viewer_role`): what needs an answer, the money, the records, and
 * the agreed details. The parts live in their own files next to this one.
 */
import { useEffect, useState } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Disclosure } from '@/components/ui/Disclosure'
import { RowLink } from '@/components/ui/RowLink'
import { Panel, RowList } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { Ended } from '@/employment/Ended'
import { counterpartName, jobPath, stillOpen } from '@/employment/job'
import { Documents } from '@/employment/Letter'
import { AskForm, EarlierQuestions, OpenQuestions } from '@/employment/Questions'
import { SalaryActions } from '@/employment/SalaryActions'
import { SalaryRecords } from '@/employment/SalaryRecords'
import { AgreementText, MoneyBreakdown, MoneyMessage, MonthSelect } from '@/employment/ui'
import { ArrivalAlerts, EditTermsForm, SalaryHistory, Terms, type JobProps } from '@/employment/WorkDetails'
import { ClashWarning, SuggestedTimes, WorkTimesForm } from '@/employment/WorkTimes'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { EmploymentDetail, EmploymentSalaryOverview } from '@/types/api'
import { currentMonth, formatDate, formatMoney, isPositive } from '@/utils/money'


/** Worker: are these details right? */
function CheckDetails({ employment, onChanged }: JobProps) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [asking, setAsking] = useState(false)
  const acknowledge = async () => {
    if (await run(() => api.acknowledgeEmployment(employment.id))) onChanged()
  }
  return (
    <div className="space-y-4 rounded-lg border border-terracotta-500 bg-white p-5">
      <h2 className="text-lg font-semibold">{t('employment.ackTitle')}</h2>
      <Terms employment={employment} />
      {asking ? (
        <AskForm employment={employment} onChanged={onChanged} onClose={() => setAsking(false)} />
      ) : (
        <>
          <p>{t('employment.ackBody')}</p>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => void acknowledge()} loading={busy}>
              {t('employment.ackButton')}
            </Button>
            <Button variant="secondary" onClick={() => setAsking(true)} disabled={busy}>
              {t('question.ask')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

/** Worker, later on: a way to say that something is not right. */
function AskLater(props: JobProps) {
  const { t } = useI18n()
  const [asking, setAsking] = useState(false)
  if (asking) return <AskForm {...props} onClose={() => setAsking(false)} />
  return (
    <Button variant="secondary" onClick={() => setAsking(true)}>
      {t('question.ask')}
    </Button>
  )
}

/** Month by month: the sum behind the sentence at the top of the page. */
function SalaryMonths({ overview }: { overview: EmploymentSalaryOverview }) {
  const { t } = useI18n()
  const [selected, setSelected] = useState(overview.months[0]?.month ?? '')
  const summary = overview.months.find((m) => m.month === selected)
  if (!summary) return <p className="text-muted">{t('salary.noMonths')}</p>
  return (
    <div className="space-y-4">
      <MonthSelect value={selected} months={overview.months.map((m) => m.month)} onChange={setSelected} />
      {!summary.active ? (
        <p className="text-muted">{t('money.notActive')}</p>
      ) : (
        <>
          {!summary.salary_set && <Alert tone="warning">{t('money.salaryNotSet')}</Alert>}
          <MoneyBreakdown figures={summary} />
        </>
      )}
      <p className="text-sm text-muted">{t('money.formula')}</p>
    </div>
  )
}

/** The answer to "how much is still open?" for this home. */
function MoneyNow({ employment, overview }: { employment: EmploymentDetail; overview: EmploymentSalaryOverview }) {
  const { t, language } = useI18n()
  const viewer = employment.viewer_role
  // This month, or the last month worked.
  const latest = overview.months.find((m) => m.month.slice(0, 7) === currentMonth()) ?? overview.months[0]
  if (!latest) return null
  const total = viewer === 'worker' ? overview.total_to_receive : overview.total_outstanding
  return (
    <Panel>
      <MoneyMessage figures={latest} month={latest.month} viewer={viewer} as="h2" />
      {Number(total) > Number(stillOpen(latest, viewer)) && (
        <p className="mt-2 font-medium text-terracotta-800">{t(`money.${viewer}.total`, { amount: formatMoney(total, language) })}</p>
      )}
      {isPositive(overview.advance_balance) && (
        <p className="mt-2 text-muted">{t('money.advanceLeft', { amount: formatMoney(overview.advance_balance, language) })}</p>
      )}
    </Panel>
  )
}

/** Keyed by id so moving between two employments loads fresh data. */
export function EmploymentDetailPage() {
  const { id = '' } = useParams()
  return <EmploymentView key={id} id={id} />
}

function EmploymentView({ id }: { id: string }) {
  const { t, language } = useI18n()
  const { hash } = useLocation()
  const { data, error, loading, reload } = useAsync(() => Promise.all([api.employment(id), api.employmentSalary(id)]))
  const loaded = data !== null
  // A link to one part of this page, for example "#advances": the part exists only now.
  useEffect(() => {
    if (loaded && hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [loaded, hash])
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [employment, overview] = data
  const isEmployer = employment.viewer_role === 'employer'
  const active = employment.status === 'active'
  const job = { employment, onChanged: reload }
  const hasOpenQuestion = employment.questions.some((question) => question.status === 'open')
  const mustConfirm = !isEmployer && active && !employment.worker_acknowledged_at && !hasOpenQuestion

  return (
    <div className="max-w-3xl space-y-7">
      <div>
        <PageTitle
          title={counterpartName(employment)}
          subtitle={!isEmployer && employment.employer?.household_name ? employment.employer.full_name : undefined}
          backTo={isEmployer ? '/employer/workers' : '/worker/work'}
        />
        <AgreementText record={employment.agreement} viewer={employment.viewer_role} />
      </div>

      {!active && <Ended {...job} />}
      {employment.schedule_change && <SuggestedTimes {...job} change={employment.schedule_change} />}
      <OpenQuestions {...job} />
      {mustConfirm && <CheckDetails {...job} />}
      {active && <ClashWarning clashes={employment.clashes} />}

      <MoneyNow employment={employment} overview={overview} />
      {isEmployer && <SalaryActions employment={employment} overview={overview} onSaved={reload} />}
      <SalaryRecords employment={employment} transactions={overview.transactions} advances={overview.advances} onChanged={reload} />

      <div>
        <Disclosure title={t('employment.details')} summary={employment.work_description}>
          <div className="space-y-5">
            <Terms employment={employment} />
            {employment.worker_acknowledged_at && (
              <StatusText tone="success">
                {t(isEmployer ? 'employment.workerAcknowledged' : 'employment.acknowledged', { date: formatDate(employment.worker_acknowledged_at, language) })}
              </StatusText>
            )}
            {isEmployer && active && <ArrivalAlerts {...job} />}
            {/* The key gives the forms fresh values after each change. */}
            <div key={employment.employer_confirmed_at} className="space-y-4">
              {active && !employment.schedule_change && <WorkTimesForm {...job} />}
              {isEmployer && active && <EditTermsForm {...job} />}
              {!isEmployer && !mustConfirm && <AskLater {...job} />}
            </div>
          </div>
        </Disclosure>
        <Disclosure title={t('salary.months')}>
          <SalaryMonths key={overview.months.length} overview={overview} />
          <SalaryHistory employment={employment} />
        </Disclosure>
        <Disclosure title={t('employment.documents')}>
          <Documents employment={employment} />
        </Disclosure>
        <EarlierQuestions questions={employment.questions} />
      </div>

      <RowList>
        <li>
          <RowLink to={`${jobPath(employment)}/days`} title={t('days.title')}>
            {t('days.linkHint')}
          </RowLink>
        </li>
        <li>
          <RowLink to={`${jobPath(employment)}/history`} title={t('timeline.link')}>
            {t('timeline.linkHint')}
          </RowLink>
        </li>
        {active && (
          <li>
            <RowLink to={`${jobPath(employment)}/end`} title={t('ending.link')}>
              {t('ending.linkHint')}
            </RowLink>
          </li>
        )}
      </RowList>
    </div>
  )
}
