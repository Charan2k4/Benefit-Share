/**
 * Ending the work in one home, step by step. Steps 1 to 6 only look and ask;
 * nothing is saved before the last step. Payments can be recorded on the way,
 * and also after the end. The worker's other homes are never touched.
 */
import { useState, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Choices } from '@/components/ui/Choices'
import { TextField } from '@/components/ui/Field'
import { Panel } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { Switch } from '@/components/ui/Switch'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { counterpartName, jobPath } from '@/employment/job'
import { PaymentForm } from '@/employment/SalaryActions'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { EmploymentDetail, EmploymentSalaryOverview, EndingPreview } from '@/types/api'
import { formatDate, formatMoney, formatMonth, isPositive, parseAmount, todayIso } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

const STEPS = 7
type SalaryChoice = 'whole' | 'days' | 'other'

/** A list of open points; "nothing open" when all counts are zero. */
function OpenPoints({ points, none }: { points: { count: number; text: string }[]; none: string }) {
  const open = points.filter((point) => point.count > 0)
  if (open.length === 0) return <p>{none}</p>
  return (
    <ul className="list-disc space-y-1 pl-5">
      {open.map((point) => (
        <li key={point.text}>{point.text}</li>
      ))}
    </ul>
  )
}

export function EndWorkPage() {
  const { id = '' } = useParams()
  const { t } = useI18n()
  const { data, error, reload } = useAsync(() => Promise.all([api.employment(id), api.employmentSalary(id)]))
  if (error) return <LoadError error={error} onRetry={reload} />
  if (!data) return <Spinner />
  const [employment, overview] = data
  if (employment.status !== 'active') {
    return (
      <div className="max-w-2xl space-y-5">
        <PageTitle title={t('ending.done.title')} backTo={jobPath(employment)} />
        <ButtonLink to={jobPath(employment)}>{t('ending.done.open')}</ButtonLink>
      </div>
    )
  }
  return <Guide employment={employment} overview={overview} onPaid={reload} />
}

function Guide({ employment, overview, onPaid }: { employment: EmploymentDetail; overview: EmploymentSalaryOverview; onPaid: () => void }) {
  const { t, language } = useI18n()
  const isEmployer = employment.viewer_role === 'employer'
  const viewer = employment.viewer_role
  const today = todayIso()
  const [step, setStep] = useState(1)
  const [day, setDay] = useState(today)
  const [reason, setReason] = useState('')
  const [preview, setPreview] = useState<EndingPreview | null>(null)
  const [choice, setChoice] = useState<SalaryChoice | null>(null)
  const [other, setOther] = useState('')
  const [paying, setPaying] = useState(false)
  const [letter, setLetter] = useState(true)
  const [problem, setProblem] = useState<string>()
  const [done, setDone] = useState(false)
  const { busy, error, run, setError } = useSubmit()
  const money = (value: string | null) => formatMoney(value, language)

  const load = (lastDay: string) => run(() => api.previewEnding(employment.id, lastDay))
  const back = () => {
    setProblem(undefined)
    setError(null)
    setPaying(false)
    setStep(step - 1)
  }

  // Only the agreed salary shrinks to the days that were worked. Extra hours and changes of that month stay.
  const agreed = overview.months.find((month) => month.month.slice(0, 7) === preview?.final_month)?.agreed_salary ?? preview?.final_month_salary ?? '0'
  const lastSalary = choice === 'days' ? preview?.part_month_salary : choice === 'other' ? parseAmount(other) : null
  const reduced = lastSalary ? Math.max(0, Number(agreed) - Number(lastSalary)) : 0
  const openAmount = preview ? String(Math.max(0, Number(preview.outstanding) - reduced)) : '0'

  const next = async () => {
    setProblem(undefined)
    if (step === 1) {
      if (!day) return setProblem(t('salary.dateRequired'))
      const found = await load(day)
      if (!found) return
      setPreview(found)
      setChoice(found.part_month && found.part_month_salary ? choice : null)
    }
    if (step === 2 && isEmployer && preview?.part_month_salary) {
      if (!choice) return setProblem(t('ending.salary.choose'))
      if (choice === 'other' && !parseAmount(other)) return setProblem(t('salary.invalidAmount'))
    }
    setPaying(false)
    setStep(step + 1)
  }

  const finish = async () => {
    const ended = await run(async () => {
      await api.endEmployment(employment.id, { end_date: day, reason: blankToNull(reason), part_month_salary: isEmployer ? (lastSalary ?? null) : null })
      return true
    })
    if (!ended) return
    // The work has ended, whatever happens with the letter: it can also be created on the next page.
    if (letter) await run(async () => (isEmployer ? await api.createLetter(employment.id) : await api.askForLetter(employment.id)))
    setDone(true)
  }

  if (done) {
    return (
      <div className="max-w-2xl space-y-5">
        <PageTitle title={t('ending.done.title')} />
        <Alert tone="success">{t(`ending.done.body.${viewer}`)}</Alert>
        {error && <Alert tone="warning">{error}</Alert>}
        <ButtonLink to={jobPath(employment)} size="lg">
          {t('ending.done.open')}
        </ButtonLink>
      </div>
    )
  }

  const step1 = (
    <>
      <TextField label={t('employment.endDate')} type="date" min={employment.start_date} max={today} value={day} onChange={(event) => setDay(event.target.value)} />
      <TextField label={t('ending.day.reason')} optional maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
    </>
  )

  const pages: Record<number, { title: string; body: (shown: EndingPreview) => ReactNode }> = {
    2: {
      title: t('ending.salary.title'),
      body: (shown) => {
        const month = formatMonth(shown.final_month, language)
        if (!shown.salary_set) return <Alert tone="warning">{t('ending.salary.notSet', { month })}</Alert>
        return (
          <>
            <p className="text-lg">{t('ending.salary.full', { month, amount: money(shown.final_month_salary) })}</p>
            {shown.part_month && <p>{t('ending.salary.part', { days: shown.days_in_employment, total: shown.days_in_month })}</p>}
            {shown.part_month_salary && !isEmployer && <p>{t('ending.salary.workerPart', { amount: money(shown.part_month_salary) })}</p>}
            {shown.part_month_salary && isEmployer && (
              <Choices<SalaryChoice>
                label={t('ending.salary.choose')}
                options={[
                  { value: 'days', label: t('ending.salary.days', { amount: money(shown.part_month_salary) }) },
                  { value: 'whole', label: t('ending.salary.whole', { amount: money(agreed) }) },
                  { value: 'other', label: t('ending.salary.other') },
                ]}
                value={choice}
                onChange={setChoice}
              />
            )}
            {choice === 'other' && <TextField label={t('ending.salary.otherLabel')} inputMode="decimal" value={other} onChange={(event) => setOther(event.target.value)} />}
          </>
        )
      },
    },
    3: {
      title: t('ending.payments.title'),
      body: (shown) => (
        <>
          <p className="text-2xl font-semibold text-brand-700">
            {isPositive(openAmount) ? t(`ending.payments.open.${viewer}`, { amount: money(openAmount) }) : t('ending.payments.done')}
          </p>
          {shown.months.length > 1 && (
            <ul>
              {shown.months.map((month) => (
                <li key={month.month}>{t('ending.payments.month', { month: formatMonth(month.month, language), amount: money(month.outstanding) })}</li>
              ))}
            </ul>
          )}
          {shown.waiting_payments > 0 && <p>{t('ending.payments.waiting', { count: shown.waiting_payments })}</p>}
          {shown.disputed_records > 0 && <Alert tone="warning">{t('ending.payments.disputed', { count: shown.disputed_records })}</Alert>}
          <p className="text-muted">{t('ending.payments.later')}</p>
          {isEmployer && isPositive(openAmount) && !paying && (
            <Button variant="secondary" onClick={() => setPaying(true)}>
              {t('ending.payments.record')}
            </Button>
          )}
          {paying && (
            <Panel>
              <PaymentForm
                employment={employment}
                overview={overview}
                onSaved={() => {
                  onPaid()
                  void load(day).then((fresh) => fresh && setPreview(fresh))
                }}
              />
            </Panel>
          )}
        </>
      ),
    },
    4: {
      title: t('ending.advances.title'),
      body: (shown) =>
        shown.advances.length === 0 ? (
          <p>{t('ending.advances.none')}</p>
        ) : (
          <>
            <p className="text-lg font-semibold">{t('ending.advances.open', { amount: money(shown.advance_balance) })}</p>
            <ul>
              {shown.advances.map((advance) => (
                <li key={advance.id}>
                  {t('ending.advances.row', { amount: money(advance.amount), date: formatDate(advance.given_on, language), remaining: money(advance.remaining) })}
                </li>
              ))}
            </ul>
            <p className="text-muted">{t(`ending.advances.hint.${viewer}`)}</p>
            {isEmployer && (
              <ButtonLink to={`${jobPath(employment)}#advances`} variant="secondary">
                {t('ending.advances.record')}
              </ButtonLink>
            )}
          </>
        ),
    },
    5: {
      title: t('ending.days.title'),
      body: (shown) => (
        <>
          {shown.still_at_work && <Alert tone="warning">{t('ending.days.atWork')}</Alert>}
          <OpenPoints
            none={t('ending.days.none')}
            points={[
              { count: shown.waiting_attendance, text: t('ending.days.attendance', { count: shown.waiting_attendance }) },
              { count: shown.waiting_leave, text: t('ending.days.leave', { count: shown.waiting_leave }) },
              { count: shown.open_questions, text: t('ending.days.questions', { count: shown.open_questions }) },
            ]}
          />
          {shown.waiting_attendance + shown.waiting_leave > 0 && (
            <ButtonLink to={isEmployer ? '/employer/requests' : `${jobPath(employment)}/days`} variant="secondary">
              {t('ending.days.open')}
            </ButtonLink>
          )}
        </>
      ),
    },
    6: {
      title: t('letter.title'),
      body: () => (
        <Switch label={t(isEmployer ? 'letter.create' : 'letter.ask')} hint={isEmployer ? t('ending.letter.hint') : undefined} checked={letter} onChange={setLetter} />
      ),
    },
    7: {
      title: t('ending.check.title'),
      body: (shown) => (
        <>
          <Panel>
            <p className="text-lg font-semibold">{counterpartName(employment)}</p>
            <p>{t('ending.check.lastDay', { date: formatDate(day, language) })}</p>
            {shown.salary_set && isEmployer && <p>{t('ending.check.salary', { amount: money(String(Number(shown.final_month_salary) - reduced)) })}</p>}
            <p>{t('ending.check.open', { amount: money(openAmount) })}</p>
          </Panel>
          <p>{t('ending.check.after')}</p>
        </>
      ),
    },
  }

  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title={t('ending.title')} subtitle={counterpartName(employment)} {...(step === 1 ? { backTo: jobPath(employment) } : { onBack: back })} />
      <p className="text-muted">{t(`ending.intro.${viewer}`)}</p>
      <div className="space-y-5">
        <div>
          <p className="text-sm text-muted">{t('ending.step', { step, total: STEPS })}</p>
          <h2 className="text-xl font-semibold">{step === 1 ? t('ending.day.title') : pages[step].title}</h2>
        </div>
        {step === 1 ? step1 : preview && pages[step].body(preview)}
        {problem && <Alert tone="error">{problem}</Alert>}
        {error && <Alert tone="error">{error}</Alert>}
        {step < STEPS ? (
          <Button size="lg" onClick={() => void next()} loading={busy}>
            {t('ending.next')}
          </Button>
        ) : (
          <Button size="lg" variant="danger" onClick={() => void finish()} loading={busy}>
            {t('ending.finish')}
          </Button>
        )}
      </div>
    </div>
  )
}
