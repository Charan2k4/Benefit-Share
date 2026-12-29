import { QrCode } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { QrScanner } from '@/components/QrScanner'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Disclosure } from '@/components/ui/Disclosure'
import { RowLink } from '@/components/ui/RowLink'
import { Block, RowList, Section, SectionHeader } from '@/components/ui/Section'
import { TextAreaField, TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { EmploymentLink } from '@/employment/EmploymentLink'
import { AgreementText, ConnectionStatusText } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { ConnectionRequest, HouseholdPreview } from '@/types/api'
import { cleanHouseholdCode, codeFromScan } from '@/utils/householdCode'
import { invitedTo, isHouseholdCode } from '@/utils/remember'
import { formatDate } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

/**
 * Step 1: scan the QR code, open the household's link, or type the code.
 * Step 2: check that it is the right home and send the request.
 */
function ConnectForm({ onSent }: { onSent: (request: ConnectionRequest) => void }) {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const invitedCode = useRef(cleanHouseholdCode(params.get('code') ?? ''))
  const [code, setCode] = useState(invitedCode.current)
  const [scanning, setScanning] = useState(false)
  const [codeError, setCodeError] = useState<string | null>(null)
  const [preview, setPreview] = useState<HouseholdPreview | null>(null)
  const [message, setMessage] = useState('')
  const [sent, setSent] = useState(false)
  const { busy, error, setError, run } = useSubmit()

  const check = async (entered: string) => {
    setSent(false)
    const cleaned = cleanHouseholdCode(entered)
    if (!isHouseholdCode(cleaned)) {
      setCodeError(t('work.codeInvalid'))
      return
    }
    setCodeError(null)
    const result = await run(() => api.previewHousehold(cleaned))
    if (result) setPreview(result)
  }

  // Came here through a link or QR code: nothing to type, show the home at once.
  useEffect(() => {
    invitedTo.clear()
    const invited = invitedCode.current
    if (!invited) return
    invitedCode.current = ''
    setParams({}, { replace: true })
    void check(invited)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only once, when the page opens
  }, [])

  const scanned = (text: string): boolean => {
    const found = codeFromScan(text)
    if (!found) return false
    setScanning(false)
    setCode(found)
    void check(found)
    return true
  }

  const send = async (event: FormEvent) => {
    event.preventDefault()
    const request = await run(() => api.sendConnectionRequest({ code: cleanHouseholdCode(code), message: blankToNull(message) }))
    if (!request) return
    onSent(request)
    setPreview(null)
    setCode('')
    setMessage('')
    setSent(true)
  }

  const reset = () => {
    setPreview(null)
    setCode('')
    setError(null)
  }

  if (scanning) return <QrScanner onRead={scanned} onClose={() => setScanning(false)} />

  return (
    <>
      {!preview && <p className="mb-4 text-muted">{t('work.connectHint')}</p>}
      {!preview && (
        <Button size="lg" className="mb-5 w-full" onClick={() => setScanning(true)} disabled={busy} icon={<QrCode className="size-6" aria-hidden />}>
          {t('scan.button')}
        </Button>
      )}
      {!preview ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void check(code)
          }}
          noValidate
          className="space-y-4"
        >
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
          <Button type="submit" variant="secondary" loading={busy} className="w-full sm:w-auto">
            {t('work.check')}
          </Button>
        </form>
      ) : (
        <form onSubmit={send} noValidate className="space-y-4">
          <div className="rounded-lg border border-brand-200 bg-brand-50 p-4">
            <p className="font-semibold text-brand-900">{t('work.confirmHousehold')}</p>
            <p className="mt-1 text-xl font-semibold">{preview.household_name ?? preview.employer_name}</p>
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
            <Button type="submit" loading={busy}>
              {t('work.sendRequest')}
            </Button>
            <Button variant="secondary" onClick={reset} disabled={busy}>
              {t('work.differentCode')}
            </Button>
          </div>
        </form>
      )}
    </>
  )
}

function RequestItem({ request, onChange }: { request: ConnectionRequest; onChange: (request: ConnectionRequest) => void }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const household = request.household
  const cancel = async () => {
    const updated = await run(() => api.cancelRequest(request.id))
    if (updated) onChange(updated)
  }
  return (
    <li className="space-y-2 py-4">
      <p className="font-semibold">{household?.household_name ?? household?.employer_name}</p>
      <ConnectionStatusText status={request.status} viewer="worker" />
      <p className="text-sm text-muted">{t('work.sentOn', { date: formatDate(request.created_at, language) })}</p>
      {request.response_note && <p className="text-sm text-muted">{t('work.employerNote', { note: request.response_note })}</p>}
      {error && <Alert tone="error">{error}</Alert>}
      {request.status === 'pending' && (
        <Button variant="secondary" onClick={() => void cancel()} loading={busy}>
          {t('work.cancelRequest')}
        </Button>
      )}
      {request.status === 'approved' && request.employment_id && (
        <TextLink to={`/worker/work/${request.employment_id}`}>
          {t('work.openHousehold')}
        </TextLink>
      )}
    </li>
  )
}

const loadWork = () => Promise.all([api.workerEmployments(), api.workerRequests()])

/** Worker: connect with households, follow requests, open each employment. */
export function WorkPage() {
  const { t } = useI18n()
  const { data, error, loading, reload, setData } = useAsync(loadWork)
  // Read once: the code disappears from the address as soon as it was used.
  const [invited] = useState(() => new URLSearchParams(window.location.search).has('code'))
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [employments, requests] = data

  const upsertRequest = (request: ConnectionRequest) => {
    const others = requests.filter((r) => r.id !== request.id)
    setData([employments, [request, ...others]])
  }

  const current = employments.filter((e) => e.status === 'active')
  const earlier = employments.filter((e) => e.status !== 'active')

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('work.title')} subtitle={t('work.hint')} />

      {current.length > 0 ? (
        <>
          <Section title={t('work.homes')}>
            <RowList>
              {current.map((employment) => (
                <li key={employment.id} className="pb-3">
                  <EmploymentLink employment={employment} to={`/worker/work/${employment.id}`} />
                  <AgreementText record={employment.agreement} viewer="worker" />
                </li>
              ))}
            </RowList>
          </Section>
          <div>
            <Disclosure title={t('work.connectAnother')} open={invited}>
              <ConnectForm onSent={upsertRequest} />
            </Disclosure>
          </div>
        </>
      ) : (
        <Block>
          <SectionHeader title={t('work.connectTitle')} />
          <ConnectForm onSent={upsertRequest} />
        </Block>
      )}

      {requests.length > 0 && (
        <Section title={t('work.requests')}>
          <RowList>
            {requests.map((request) => (
              <RequestItem key={request.id} request={request} onChange={upsertRequest} />
            ))}
          </RowList>
        </Section>
      )}

      <RowList>
        <li>
          <RowLink to="/worker/calendar" title={t('calendar.title')}>
            {t('calendar.hint')}
          </RowLink>
        </li>
        <li>
          <RowLink to="/worker/leave" title={t('leave.title')}>
            {t('leave.hint')}
          </RowLink>
        </li>
        <li>
          <RowLink to="/worker/work-history" title={t('jobs.title')}>
            {t('jobs.link')}
          </RowLink>
        </li>
      </RowList>

      {earlier.length > 0 && (
        <Section title={t('work.earlier')}>
          <RowList>
            {earlier.map((employment) => (
              <li key={employment.id}>
                <EmploymentLink employment={employment} to={`/worker/work/${employment.id}`} />
              </li>
            ))}
          </RowList>
        </Section>
      )}
    </div>
  )
}
