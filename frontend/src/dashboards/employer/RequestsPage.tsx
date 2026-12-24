import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { MoneyHelpRequests } from '@/assistance/MoneyHelpRequests'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { RowList, Section } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { HouseholdCodeCard } from '@/dashboards/employer/HouseholdCodeCard'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { newSlot, readSlots, type SlotDraft } from '@/employment/schedule'
import { ScheduleEditor } from '@/employment/ScheduleEditor'
import { ConfirmCheckbox, ConnectionStatusText } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import { SocietyQuestions } from '@/society/MySociety'
import type { ConnectionRequest, SharedAid } from '@/types/api'
import { formatDate, isPositive, parseAmount, todayIso } from '@/utils/money'
import { formatPhone } from '@/utils/phone'
import { blankToNull } from '@/utils/validation'
import { LeaveRequests, WaitingDays } from '@/workdays/EmployerAnswers'

/** The employer confirms the work terms (and optionally the salary) before approving. */
function ApproveForm({ request, onDone, onCancel }: { request: ConnectionRequest; onDone: (updated: ConnectionRequest) => void; onCancel: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const suggested = request.suggested
  const [work, setWork] = useState(suggested?.work_description ?? '')
  const [start, setStart] = useState(suggested?.start_date ?? todayIso())
  const [times, setTimes] = useState<SlotDraft[]>(() => [newSlot()])
  const [payDay, setPayDay] = useState('')
  const [salary, setSalary] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const day = payDay.trim() === '' ? null : Number(payDay)
    const amount = salary.trim() === '' ? null : parseAmount(salary)
    const schedule = readSlots(times)
    const next = {
      work: work.trim().length >= 2 ? undefined : t('validation.required'),
      start: start ? undefined : t('salary.dateRequired'),
      times: schedule && 'error' in schedule ? t(schedule.error) : undefined,
      payDay: day === null || (Number.isInteger(day) && day >= 1 && day <= 31) ? undefined : t('employment.paymentDayInvalid'),
      salary: salary.trim() === '' || amount ? undefined : t('salary.invalidAmount'),
      confirm: confirmed ? undefined : t('employment.confirmRequired'),
    }
    setErrors(next)
    if (Object.values(next).some(Boolean) || (schedule && 'error' in schedule)) return
    const employment = await run(() =>
      api.approveRequest(request.id, {
        work_description: work.trim(),
        start_date: start,
        schedule,
        payment_day: day,
        monthly_salary: amount,
        confirm_details: true,
      }),
    )
    if (employment) onDone({ ...request, status: 'approved', employment_id: employment.id, decided_at: new Date().toISOString() })
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4 rounded-xl border border-brand-200 bg-brand-50/40 p-4">
      <p className="font-bold">{t('requests.approveTitle')}</p>
      <TextField label={t('employment.work')} hint={t('fields.aboutWorkHint')} maxLength={300} value={work} onChange={(e) => setWork(e.target.value)} error={errors.work} />
      <TextField label={t('employment.startDate')} type="date" value={start} onChange={(e) => setStart(e.target.value)} error={errors.start} />
      <div className="space-y-2">
        <ScheduleEditor value={times} onChange={setTimes} optional error={errors.times} />
        {suggested?.work_schedule && <p className="text-sm text-muted">{t('schedule.agencyNote', { text: suggested.work_schedule })}</p>}
      </div>
      <TextField label={t('employment.paymentDay')} optional inputMode="numeric" value={payDay} onChange={(e) => setPayDay(e.target.value)} error={errors.payDay} />
      <TextField
        label={t('salary.monthlyAmount')}
        hint={t('requests.monthlySalaryHint')}
        optional
        inputMode="decimal"
        value={salary}
        onChange={(e) => setSalary(e.target.value)}
        error={errors.salary}
      />
      <ConfirmCheckbox checked={confirmed} onChange={setConfirmed} label={t('employment.confirmDetails')} error={errors.confirm} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy}>
          {t('requests.approve')}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

function RejectForm({ request, onDone, onCancel }: { request: ConnectionRequest; onDone: (updated: ConnectionRequest) => void; onCancel: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [note, setNote] = useState('')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const updated = await run(() => api.rejectRequest(request.id, blankToNull(note)))
    if (updated) onDone(updated)
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-xl bg-sand-50 p-4">
      <TextField label={t('requests.rejectNote')} optional maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="danger" loading={busy}>
          {t('requests.reject')}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

function RequestCard({ request, onChange }: { request: ConnectionRequest; onChange: (updated: ConnectionRequest) => void }) {
  const { t, language } = useI18n()
  const [mode, setMode] = useState<null | 'approve' | 'reject'>(null)
  const worker = request.worker
  const done = (updated: ConnectionRequest) => {
    setMode(null)
    onChange(updated)
  }
  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-bold">{worker?.full_name}</p>
        <ConnectionStatusText status={request.status} viewer="employer" />
        <p className="text-sm text-muted">{[formatPhone(worker?.phone), worker?.general_location].filter(Boolean).join(' · ')}</p>
        {request.suggested && <p className="text-sm text-muted">{t('requests.fromAgency', { agency: request.suggested.agency_name })}</p>}
        <p className="text-sm text-muted">{t('requests.receivedOn', { date: formatDate(request.created_at, language) })}</p>
      </div>
      {request.message && <p className="rounded-xl bg-sand-50 p-3">{t('requests.workerMessage', { message: request.message })}</p>}
      {request.status === 'approved' && request.employment_id && (
        <TextLink to={`/employer/workers/${request.employment_id}`}>
          {t('requests.openWorker')}
        </TextLink>
      )}
      {request.status === 'pending' && mode === null && (
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => setMode('approve')}>
            {t('requests.approve')}
          </Button>
          <Button variant="secondary" onClick={() => setMode('reject')}>
            {t('requests.reject')}
          </Button>
        </div>
      )}
      {mode === 'approve' && <ApproveForm request={request} onDone={done} onCancel={() => setMode(null)} />}
      {mode === 'reject' && <RejectForm request={request} onDone={done} onCancel={() => setMode(null)} />}
    </li>
  )
}

/** A request for help with money that this household has not answered yet. */
const needsAnswer = (aid: SharedAid) => aid.open && !aid.declined && !isPositive(aid.promised) && !isPositive(aid.given)

const loadRequests = () => Promise.all([api.employerRequests(), api.employerProfile(), api.employerLeave('pending'), api.waitingAttendance(), api.sharedMoneyHelp(), api.mySociety()])

/** Employer: everything that needs an answer, and the code to add another worker. */
export function RequestsPage() {
  const { t } = useI18n()
  const { data, error, loading, reload, setData } = useAsync(loadRequests)
  const [approvedName, setApprovedName] = useState<string | null>(null)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [requests, { employer }, leaves, waitingDays, moneyHelp, society] = data
  const pending = requests.filter((r) => r.status === 'pending')
  const recentlyDecided = requests.filter((r) => r.status !== 'pending')
  const societyAsks = society.status === 'waiting_household' || society.workers.some((link) => link.status === 'waiting_household')
  const nothingToAnswer = pending.length === 0 && leaves.length === 0 && waitingDays.length === 0 && !moneyHelp.some(needsAnswer) && !societyAsks

  const update = (updated: ConnectionRequest) => {
    setApprovedName(updated.status === 'approved' ? (updated.worker?.full_name ?? '') : null)
    setData([requests.map((r) => (r.id === updated.id ? updated : r)), data[1], leaves, waitingDays, moneyHelp, society])
  }

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('requests.title')} />
      {approvedName !== null && (
        <Alert tone="success">
          {t('requests.approved', { name: approvedName })}{' '}
          <Link to="/employer/workers" className="font-semibold underline">
            {t('nav.workers')}
          </Link>
        </Alert>
      )}
      {nothingToAnswer && <EmptyState title={t('requests.none')} description={t('requests.noneHint')} />}
      {pending.length > 0 && (
        <Section title={t('requests.pending')}>
          <RowList>
            {pending.map((request) => (
              <RequestCard key={request.id} request={request} onChange={update} />
            ))}
          </RowList>
        </Section>
      )}
      <SocietyQuestions view={society} onChanged={reload} />
      <LeaveRequests leaves={leaves} onAnswered={reload} />
      <WaitingDays groups={waitingDays} onAnswered={reload} />
      <MoneyHelpRequests requests={moneyHelp} onChanged={reload} />
      <HouseholdCodeCard employer={employer} />
      {recentlyDecided.length > 0 && (
        <Section title={t('requests.past')}>
          <RowList>
            {recentlyDecided.map((request) => (
              <RequestCard key={request.id} request={request} onChange={update} />
            ))}
          </RowList>
        </Section>
      )}
    </div>
  )
}
