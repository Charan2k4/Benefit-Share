import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { MoneyHelpRequests } from '@/assistance/MoneyHelpRequests'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { RowList, Section } from '@/components/ui/Section'
import { EmptyState } from '@/components/ui/EmptyState'
import { TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { ApproveSteps } from '@/dashboards/employer/ApproveSteps'
import { HouseholdCodeCard } from '@/dashboards/employer/HouseholdCodeCard'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { ConnectionStatusText } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import { SocietyQuestions } from '@/society/MySociety'
import type { ConnectionRequest, SharedAid } from '@/types/api'
import { formatDate, isPositive } from '@/utils/money'
import { formatPhone } from '@/utils/phone'
import { blankToNull } from '@/utils/validation'
import { LeaveRequests, WaitingDays } from '@/workdays/EmployerAnswers'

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
    <form onSubmit={submit} noValidate className="space-y-3 border-l-2 border-brand-700 pl-4">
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
        <p className="text-lg font-semibold">{worker?.full_name}</p>
        <ConnectionStatusText status={request.status} viewer="employer" />
        <p className="text-sm text-muted">{[formatPhone(worker?.phone), worker?.general_location].filter(Boolean).join(' · ')}</p>
        {request.suggested && <p className="text-sm text-muted">{t('requests.fromAgency', { agency: request.suggested.agency_name })}</p>}
        <p className="text-sm text-muted">{t('requests.receivedOn', { date: formatDate(request.created_at, language) })}</p>
      </div>
      {request.message && <p className="rounded-lg bg-sand-50 p-3">{t('requests.workerMessage', { message: request.message })}</p>}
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
      {mode === 'approve' && (
        <ApproveSteps
          request={request}
          onDone={(employment) => done({ ...request, status: 'approved', employment_id: employment.id, decided_at: employment.employer_confirmed_at })}
          onCancel={() => setMode(null)}
        />
      )}
      {mode === 'reject' && <RejectForm request={request} onDone={done} onCancel={() => setMode(null)} />}
    </li>
  )
}

/** A request for help with money that this household has not answered yet. */
const needsAnswer = (aid: SharedAid) => aid.open && !aid.declined && !aid.offered && !isPositive(aid.given)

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
      <PageTitle title={t('requests.title')} subtitle={t('requests.hint')} />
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
