import { Check, Inbox, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Card, SectionHeader } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { ConnectionCodeCard } from '@/dashboards/employer/ConnectionCodeCard'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { ConfirmCheckbox, ConnectionBadge } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { ConnectionRequest } from '@/types/api'
import { formatDate, parseAmount, todayIso } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

/** The employer confirms the work terms (and optionally the salary) before approving. */
function ApproveForm({ request, onDone, onCancel }: { request: ConnectionRequest; onDone: (updated: ConnectionRequest) => void; onCancel: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit(t('errors.generic'))
  const [work, setWork] = useState('')
  const [start, setStart] = useState(todayIso())
  const [schedule, setSchedule] = useState('')
  const [payDay, setPayDay] = useState('')
  const [salary, setSalary] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const day = payDay.trim() === '' ? null : Number(payDay)
    const amount = salary.trim() === '' ? null : parseAmount(salary)
    const next = {
      work: work.trim().length >= 2 ? undefined : t('validation.required'),
      start: start ? undefined : t('salary.dateRequired'),
      payDay: day === null || (Number.isInteger(day) && day >= 1 && day <= 31) ? undefined : t('employment.paymentDay'),
      salary: salary.trim() === '' || amount ? undefined : t('salary.invalidAmount'),
      confirm: confirmed ? undefined : t('employment.confirmRequired'),
    }
    setErrors(next)
    if (Object.values(next).some(Boolean)) return
    const employment = await run(() =>
      api.approveRequest(request.id, {
        work_description: work.trim(),
        start_date: start,
        work_schedule: blankToNull(schedule),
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
      <TextField label={t('employment.schedule')} optional maxLength={300} value={schedule} onChange={(e) => setSchedule(e.target.value)} />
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
        <Button type="submit" loading={busy} icon={<Check className="size-5" aria-hidden />}>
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
  const { busy, error, run } = useSubmit(t('errors.generic'))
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
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-lg font-bold">{worker?.full_name}</p>
          <p className="text-sm text-muted">
            {[worker?.phone, worker?.general_location].filter(Boolean).join(' · ')}
          </p>
          <p className="text-sm text-muted">{t('requests.receivedOn', { date: formatDate(request.created_at, language) })}</p>
        </div>
        <ConnectionBadge status={request.status} />
      </div>
      {request.message && <p className="rounded-xl bg-sand-50 p-3 text-sm">{t('requests.workerMessage', { message: request.message })}</p>}
      {request.status === 'approved' && request.employment_id && (
        <Link to={`/employer/workers/${request.employment_id}`} className="inline-block font-semibold text-brand-700 hover:underline">
          {t('common.view')}
        </Link>
      )}
      {request.status === 'pending' && mode === null && (
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => setMode('approve')} icon={<Check className="size-5" aria-hidden />}>
            {t('requests.approve')}
          </Button>
          <Button variant="secondary" onClick={() => setMode('reject')} icon={<X className="size-5" aria-hidden />}>
            {t('requests.reject')}
          </Button>
        </div>
      )}
      {mode === 'approve' && <ApproveForm request={request} onDone={done} onCancel={() => setMode(null)} />}
      {mode === 'reject' && <RejectForm request={request} onDone={done} onCancel={() => setMode(null)} />}
    </li>
  )
}

const loadRequests = () => Promise.all([api.employerRequests(), api.employerProfile()])

/** Employer: share the household code and answer worker requests. */
export function RequestsPage() {
  const { t } = useI18n()
  const { data, error, loading, reload, setData } = useAsync(loadRequests)
  const [approvedName, setApprovedName] = useState<string | null>(null)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [requests, { employer }] = data
  const pending = requests.filter((r) => r.status === 'pending')
  const recentlyDecided = requests.filter((r) => r.status !== 'pending')

  const update = (updated: ConnectionRequest) => {
    setApprovedName(updated.status === 'approved' ? (updated.worker?.full_name ?? '') : null)
    setData([requests.map((r) => (r.id === updated.id ? updated : r)), data[1]])
  }

  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('requests.title')} subtitle={t('requests.subtitle')} />
      {approvedName !== null && (
        <Alert tone="success">
          {t('requests.approved', { name: approvedName })}{' '}
          <Link to="/employer/workers" className="font-semibold underline">
            {t('nav.workers')}
          </Link>
        </Alert>
      )}
      <ConnectionCodeCard code={employer.connection_code} />
      <Card>
        <SectionHeader title={t('requests.pending')} icon={<Inbox className="size-5" aria-hidden />} />
        {pending.length === 0 ? (
          <EmptyState icon={<Inbox className="size-6" aria-hidden />} title={t('requests.none')} description={t('requests.noneHint')} />
        ) : (
          <ul className="divide-y divide-sand-200">
            {pending.map((request) => (
              <RequestCard key={request.id} request={request} onChange={update} />
            ))}
          </ul>
        )}
      </Card>
      {recentlyDecided.length > 0 && (
        <Card>
          <SectionHeader title={t('requests.past')} />
          <ul className="divide-y divide-sand-200">
            {recentlyDecided.map((request) => (
              <RequestCard key={request.id} request={request} onChange={update} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
