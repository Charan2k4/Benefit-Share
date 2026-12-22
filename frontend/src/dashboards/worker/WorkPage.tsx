import { ChevronRight, Home, Inbox, KeyRound, Send } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Card, SectionHeader } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { TextAreaField, TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { EmploymentLink } from '@/employment/EmploymentLink'
import { ConnectionBadge } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { ConnectionRequest, HouseholdPreview } from '@/types/api'
import { formatDate } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

const cleanCode = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Step 1: enter the employer's code and check it. Step 2: confirm the household and send. */
function ConnectForm({ onSent }: { onSent: (request: ConnectionRequest) => void }) {
  const { t } = useI18n()
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState<string | null>(null)
  const [preview, setPreview] = useState<HouseholdPreview | null>(null)
  const [message, setMessage] = useState('')
  const [sent, setSent] = useState(false)
  const { busy, error, setError, run } = useSubmit(t('errors.generic'))

  const check = async (event: FormEvent) => {
    event.preventDefault()
    setSent(false)
    const cleaned = cleanCode(code)
    if (cleaned.length !== 8) {
      setCodeError(t('work.codeInvalid'))
      return
    }
    setCodeError(null)
    const result = await run(() => api.previewHousehold(cleaned))
    if (result) setPreview(result)
  }

  const send = async (event: FormEvent) => {
    event.preventDefault()
    const request = await run(() => api.sendConnectionRequest({ code: cleanCode(code), message: blankToNull(message) }))
    if (!request) return
    onSent(request)
    setPreview(null)
    setCode('')
    setMessage('')
    setSent(true)
  }

  const reset = () => {
    setPreview(null)
    setError(null)
  }

  return (
    <Card>
      <SectionHeader title={t('work.connectTitle')} description={t('work.connectHint')} icon={<KeyRound className="size-5" aria-hidden />} />
      {!preview ? (
        <form onSubmit={check} noValidate className="space-y-4">
          <TextField
            label={t('work.code')}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            maxLength={12}
            placeholder="ABCD2345"
            className="font-mono text-xl tracking-widest uppercase"
            error={codeError ?? undefined}
          />
          {error && <Alert tone="error">{error}</Alert>}
          {sent && <Alert tone="success">{t('work.requestSent')}</Alert>}
          <Button type="submit" loading={busy} className="w-full sm:w-auto">
            {t('work.check')}
          </Button>
        </form>
      ) : (
        <form onSubmit={send} noValidate className="space-y-4">
          <div className="rounded-xl border border-brand-200 bg-brand-50 p-4">
            <p className="text-sm font-semibold text-brand-900">{t('work.confirmHousehold')}</p>
            <p className="mt-1 text-xl font-bold">{preview.household_name ?? preview.employer_name}</p>
            {preview.household_name && <p className="text-muted">{preview.employer_name}</p>}
            {(preview.society_name || preview.city) && (
              <p className="text-muted">{[preview.society_name, preview.city].filter(Boolean).join(', ')}</p>
            )}
          </div>
          <TextAreaField
            label={t('work.message')}
            hint={t('work.messageHint')}
            optional
            rows={2}
            maxLength={500}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
          />
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" loading={busy} icon={<Send className="size-5" aria-hidden />}>
              {t('work.sendRequest')}
            </Button>
            <Button variant="secondary" onClick={reset} disabled={busy}>
              {t('work.differentCode')}
            </Button>
          </div>
        </form>
      )}
    </Card>
  )
}

function RequestItem({ request, onChange }: { request: ConnectionRequest; onChange: (request: ConnectionRequest) => void }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit(t('errors.generic'))
  const household = request.household
  const cancel = async () => {
    const updated = await run(() => api.cancelRequest(request.id))
    if (updated) onChange(updated)
  }
  return (
    <li className="space-y-2 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{household?.household_name ?? household?.employer_name}</p>
          <p className="text-sm text-muted">{t('work.sentOn', { date: formatDate(request.created_at, language) })}</p>
        </div>
        <ConnectionBadge status={request.status} />
      </div>
      {request.response_note && <p className="text-sm text-muted">{t('work.employerNote', { note: request.response_note })}</p>}
      {error && <Alert tone="error">{error}</Alert>}
      {request.status === 'pending' && (
        <Button variant="secondary" onClick={() => void cancel()} loading={busy}>
          {t('work.cancelRequest')}
        </Button>
      )}
      {request.status === 'approved' && request.employment_id && (
        <Link to={`/worker/work/${request.employment_id}`} className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline">
          {t('common.view')}
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      )}
    </li>
  )
}

const loadWork = () => Promise.all([api.workerEmployments(), api.workerRequests()])

/** Worker: connect with households, follow requests, open each employment. */
export function WorkPage() {
  const { t } = useI18n()
  const { data, error, loading, reload, setData } = useAsync(loadWork)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [employments, requests] = data

  const upsertRequest = (request: ConnectionRequest) => {
    const others = requests.filter((r) => r.id !== request.id)
    setData([employments, [request, ...others]])
  }

  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('work.title')} subtitle={t('work.subtitle')} />

      <section aria-labelledby="households-heading" className="space-y-3">
        <h2 id="households-heading" className="text-xl font-bold">
          {t('worker.households')}
        </h2>
        {employments.length === 0 ? (
          <EmptyState icon={<Home className="size-6" aria-hidden />} title={t('worker.noHouseholds')} description={t('worker.noHouseholdsHint')} />
        ) : (
          <ul className="space-y-3">
            {employments.map((employment) => (
              <li key={employment.id}>
                <EmploymentLink employment={employment} to={`/worker/work/${employment.id}`} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConnectForm onSent={upsertRequest} />

      <Card>
        <SectionHeader title={t('work.requests')} icon={<Inbox className="size-5" aria-hidden />} />
        {requests.length === 0 ? (
          <p className="text-muted">{t('work.noRequests')}</p>
        ) : (
          <ul className="divide-y divide-sand-200">
            {requests.map((request) => (
              <RequestItem key={request.id} request={request} onChange={upsertRequest} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
