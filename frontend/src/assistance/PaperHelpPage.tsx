import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Quote, Rules, WhereAndWhen } from '@/assistance/HelpParts'
import { HELP_KINDS, HELP_TIMES } from '@/assistance/options'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block } from '@/components/ui/Section'
import { Choices, ManyChoices } from '@/components/ui/Choices'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { Disclosure } from '@/components/ui/Disclosure'
import { TextAreaField, TextField } from '@/components/ui/Field'
import { PhoneLink } from '@/components/ui/PhoneLink'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { HelpKind, HelpTime, PaperHelpHome, PaperHelpRequest, VolunteerOffer } from '@/types/api'
import { formatDate } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

interface AskFormProps {
  home: PaperHelpHome
  kind: HelpKind | null
  onSent: (home: PaperHelpHome) => void
  onCancel: () => void
}

function AskForm({ home, kind: asked, onSent, onCancel }: AskFormProps) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [kind, setKind] = useState<HelpKind | null>(asked)
  const [city, setCity] = useState(home.suggested_city ?? '')
  const [area, setArea] = useState(home.suggested_area ?? '')
  const [times, setTimes] = useState<HelpTime[]>([])
  const [details, setDetails] = useState('')
  const [errors, setErrors] = useState<{ kind?: string; city?: string }>({})

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const place = city.trim()
    setErrors({ kind: kind ? undefined : t('plan.choose'), city: place ? undefined : t('validation.required') })
    if (!kind || !place) return
    const result = await run(() => api.askVolunteers({ kind, city: place, area: blankToNull(area), times, details: blankToNull(details) }))
    if (result) onSent(result)
  }
  return (
    <Block>
      <form onSubmit={submit} noValidate className="space-y-5">
        <Choices
          label={t('paperHelp.kind')}
          options={HELP_KINDS.map(({ kind: value, icon }) => ({ value, icon, label: t(`helpKind.${value}`) }))}
          value={kind}
          onChange={setKind}
          error={errors.kind}
        />
        <TextField label={t('fields.city')} autoComplete="address-level2" maxLength={100} value={city} onChange={(event) => setCity(event.target.value)} error={errors.city} />
        <TextField label={t('paperHelp.area')} hint={t('paperHelp.areaHint')} optional maxLength={80} value={area} onChange={(event) => setArea(event.target.value)} />
        <ManyChoices
          label={t('paperHelp.times')}
          hint={t('paperHelp.timesHint')}
          optional
          twoColumns
          options={HELP_TIMES.map((value) => ({ value, label: t(`helpTime.${value}`) }))}
          value={times}
          onChange={setTimes}
        />
        <TextAreaField label={t('paperHelp.details')} hint={t('paperHelp.detailsHint')} optional maxLength={500} value={details} onChange={(event) => setDetails(event.target.value)} />
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" size="lg" loading={busy}>
            {t('paperHelp.send')}
          </Button>
          <Button variant="secondary" size="lg" onClick={onCancel} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    </Block>
  )
}

type Update = (home: PaperHelpHome) => void

/** A volunteer wants to help. The worker decides. */
function Offer({ offer, onChanged }: { offer: VolunteerOffer; onChanged: Update }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const answer = async (yes: boolean) => {
    const home = await run(() => api.answerVolunteer(offer.id, yes))
    if (home) onChanged(home)
  }
  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-semibold">{t('paperHelp.offers', { name: offer.name })}</p>
        {offer.about && <p>{offer.about}</p>}
        <WhereAndWhen city={offer.city} areas={offer.areas} times={offer.times} />
      </div>
      {offer.message && <Quote>{offer.message}</Quote>}
      <p className="text-sm text-muted">{t('paperHelp.seesNumber')}</p>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => void answer(true)} loading={busy}>
          {t('paperHelp.yes')}
        </Button>
        <Button variant="secondary" onClick={() => void answer(false)} disabled={busy}>
          {t('paperHelp.no')}
        </Button>
      </div>
    </li>
  )
}

/** The volunteer who helps now, with the number to call. */
function Helper({ request, offer, onChanged }: { request: PaperHelpRequest; offer: VolunteerOffer; onChanged: Update }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [stopping, setStopping] = useState(false)
  const finish = async (action: () => Promise<PaperHelpHome>) => {
    const home = await run(action)
    if (home) onChanged(home)
  }
  return (
    <div className="space-y-4">
      <div>
        <p className="text-lg font-semibold">{t('paperHelp.helps', { name: offer.name })}</p>
        {offer.about && <p>{offer.about}</p>}
      </div>
      {offer.message && <Quote>{offer.message}</Quote>}
      {offer.phone && <PhoneLink phone={offer.phone} />}
      {error && !stopping && <Alert tone="error">{error}</Alert>}
      {stopping ? (
        <ReasonForm
          label={t('paperHelp.stopReason')}
          explain={t('paperHelp.stopHint', { name: offer.name })}
          button={t('paperHelp.stopButton')}
          danger
          busy={busy}
          error={error}
          onSubmit={(reason) => void finish(() => api.endVolunteerHelp(offer.id, reason))}
          onCancel={() => setStopping(false)}
        />
      ) : (
        <div className="flex flex-col items-start gap-2">
          <Button onClick={() => void finish(() => api.closePaperHelp(request.id, 'done'))} loading={busy}>
            {t('paperHelp.done')}
          </Button>
          <Button variant="ghost" className="-ml-5 text-left" onClick={() => setStopping(true)} disabled={busy}>
            {t('paperHelp.stop')}
          </Button>
        </div>
      )}
    </div>
  )
}

function RequestText({ request }: { request: PaperHelpRequest }) {
  const { t, language } = useI18n()
  return (
    <div>
      <h2 className="text-xl font-semibold">{t(`helpKind.${request.kind}`)}</h2>
      <p className="text-sm text-muted">{t('aid.askedOn', { date: formatDate(request.created_at, language) })}</p>
    </div>
  )
}

function OpenRequest({ request, onChanged }: { request: PaperHelpRequest; onChanged: Update }) {
  const { t } = useI18n()
  const helper = request.offers.find((offer) => offer.status === 'accepted')
  const waiting = request.offers.filter((offer) => offer.status === 'offered')
  return (
    <Block className="space-y-4">
      <RequestText request={request} />
      {request.details && <Quote>{request.details}</Quote>}
      {helper ? (
        <Helper request={request} offer={helper} onChanged={onChanged} />
      ) : (
        <>
          <WhereAndWhen city={request.city} areas={request.area ? [request.area] : []} times={request.times} />
          {waiting.length === 0 ? (
            <StatusText>{t('paperHelp.nobodyYet')}</StatusText>
          ) : (
            <ul className="divide-y divide-sand-200 border-y border-sand-200">
              {waiting.map((offer) => (
                <Offer key={offer.id} offer={offer} onChanged={onChanged} />
              ))}
            </ul>
          )}
          <CancelRequest request={request} onChanged={onChanged} />
        </>
      )}
    </Block>
  )
}

function CancelRequest({ request, onChanged }: { request: PaperHelpRequest; onChanged: Update }) {
  const { t } = useI18n()
  const cancel = async () => onChanged(await api.closePaperHelp(request.id, 'cancel'))
  return <ConfirmAction flush label={t('paperHelp.cancel')} explain={t('paperHelp.cancelAsk')} action={cancel} onDone={() => undefined} />
}

/** Worker: get help with papers and forms from a volunteer near them. */
export function PaperHelpPage() {
  const { t } = useI18n()
  const [params] = useSearchParams()
  const wanted = HELP_KINDS.find(({ kind }) => kind === params.get('kind'))?.kind ?? null
  const { data, error, loading, reload, setData } = useAsync(api.paperHelp)
  const [asking, setAsking] = useState(wanted !== null)
  const [sent, setSent] = useState(false)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const open = data.requests.filter((request) => request.status === 'open' || request.status === 'matched')
  const older = data.requests.filter((request) => !open.includes(request))

  const ask = () => {
    setSent(false)
    setAsking(true)
  }
  const done = (home: PaperHelpHome) => {
    setData(home)
    setAsking(false)
    setSent(true)
    window.scrollTo({ top: 0 })
  }
  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('paperHelp.title')} subtitle={t('paperHelp.hint')} backTo="/worker/help/papers" />
      {sent && <Alert tone="success">{t('paperHelp.sent')}</Alert>}
      {asking ? (
        <AskForm home={data} kind={wanted} onSent={done} onCancel={() => setAsking(false)} />
      ) : (
        <Button size="lg" variant={open.length > 0 ? 'secondary' : 'primary'} className="w-full sm:w-auto" onClick={ask}>
          {t('paperHelp.ask')}
        </Button>
      )}
      {open.map((request) => (
        <OpenRequest key={request.id} request={request} onChanged={setData} />
      ))}
      <Rules title={t('paperHelp.safety')} rules={['paperHelp.safety1', 'paperHelp.safety2', 'paperHelp.safety3']} />
      {older.length > 0 && (
        <Disclosure title={t('paperHelp.older')}>
          <ul className="divide-y divide-sand-200">
            {older.map((request) => (
              <li key={request.id} className="py-4 first:pt-0 last:pb-0">
                <RequestText request={request} />
                <StatusText>{t(request.status === 'done' ? 'paperHelp.finished' : 'paperHelp.cancelled')}</StatusText>
                {request.offers
                  .filter((offer) => offer.status === 'done')
                  .map((offer) => (
                    <StatusText key={offer.id}>{t('paperHelp.helped', { name: offer.name })}</StatusText>
                  ))}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  )
}
