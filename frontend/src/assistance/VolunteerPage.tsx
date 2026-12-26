import { useEffect, useState, type FormEvent } from 'react'
import { Quote, Rules, WhereAndWhen } from '@/assistance/HelpParts'
import { HELP_KINDS, HELP_TIMES } from '@/assistance/options'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, RowList, Section } from '@/components/ui/Section'
import { ManyChoices } from '@/components/ui/Choices'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { TextAreaField, TextField } from '@/components/ui/Field'
import { PhoneField } from '@/components/ui/PhoneField'
import { PhoneLink } from '@/components/ui/PhoneLink'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { Switch } from '@/components/ui/Switch'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { SharedCopies } from '@/files/SharedCopies'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import type { TranslationKey } from '@/i18n'
import { api } from '@/services/api'
import type { HelpKind, HelpTime, OpenPaperHelp, Volunteer, VolunteerHome, VolunteerMatch } from '@/types/api'
import { formatDate } from '@/utils/money'
import { splitPhone, toMobileNumber } from '@/utils/phone'
import { wantsToVolunteer } from '@/utils/remember'
import { profilePath } from '@/utils/roles'
import { blankToNull, splitList } from '@/utils/validation'

type Update = (home: VolunteerHome) => void

const RULES: TranslationKey[] = ['volunteer.rule1', 'volunteer.rule2', 'volunteer.rule3']

function DetailsForm({ saved, button, onSaved }: { saved: Volunteer | null; button: string; onSaved: Update }) {
  const { t } = useI18n()
  const { profile } = useAuth()
  const { busy, error, run } = useSubmit()
  const [phone, setPhone] = useState(() => splitPhone(saved?.contact_phone ?? profile?.phone))
  const [city, setCity] = useState(saved?.city ?? '')
  const [areas, setAreas] = useState(saved?.areas.join(', ') ?? '')
  const [skills, setSkills] = useState<HelpKind[]>(saved?.skills ?? [])
  const [times, setTimes] = useState<HelpTime[]>(saved?.times ?? [])
  const [about, setAbout] = useState(saved?.about ?? '')
  const [done, setDone] = useState(false)
  const [errors, setErrors] = useState<{ phone?: string; city?: string; skills?: string; times?: string }>({})

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const number = toMobileNumber(phone.code, phone.number)
    const place = city.trim()
    setErrors({
      phone: number ? undefined : t('validation.phoneInvalid'),
      city: place ? undefined : t('validation.required'),
      skills: skills.length > 0 ? undefined : t('volunteer.chooseOne'),
      times: times.length > 0 ? undefined : t('volunteer.chooseOne'),
    })
    if (!number || !place || skills.length === 0 || times.length === 0) return
    const home = await run(() => api.saveVolunteer({ contact_phone: number, city: place, areas: splitList(areas), skills, times, about: blankToNull(about) }))
    if (!home) return
    setDone(true)
    onSaved(home)
  }
  return (
    <form onSubmit={submit} onChange={() => setDone(false)} noValidate className="space-y-5">
      <ManyChoices
        label={t('volunteer.skills')}
        options={HELP_KINDS.map(({ kind, icon }) => ({ value: kind, icon, label: t(`helpKind.${kind}`) }))}
        value={skills}
        onChange={setSkills}
        error={errors.skills}
      />
      <TextField label={t('fields.city')} autoComplete="address-level2" maxLength={100} value={city} onChange={(event) => setCity(event.target.value)} error={errors.city} />
      <TextField label={t('volunteer.areas')} hint={t('volunteer.areasHint')} optional maxLength={1000} value={areas} onChange={(event) => setAreas(event.target.value)} />
      <ManyChoices
        label={t('volunteer.times')}
        twoColumns
        options={HELP_TIMES.map((value) => ({ value, label: t(`helpTime.${value}`) }))}
        value={times}
        onChange={setTimes}
        error={errors.times}
      />
      <PhoneField label={t('fields.phone')} hint={t('volunteer.phoneHint')} value={phone} onChange={setPhone} error={errors.phone} />
      <TextAreaField label={t('volunteer.about')} hint={t('volunteer.aboutHint')} optional maxLength={300} value={about} onChange={(event) => setAbout(event.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      {done && <Alert tone="success">{t('profile.saved')}</Alert>}
      <Button type="submit" size="lg" className="w-full sm:w-auto" loading={busy}>
        {button}
      </Button>
    </form>
  )
}

function OpenRequest({ request, onChanged }: { request: OpenPaperHelp; onChanged: Update }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const [offering, setOffering] = useState(false)
  const [words, setWords] = useState('')
  const send = async (event: FormEvent) => {
    event.preventDefault()
    const home = await run(() => api.offerHelp(request.id, blankToNull(words)))
    if (home) onChanged(home)
  }
  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-semibold">{t(`helpKind.${request.kind}`)}</p>
        {request.near && <StatusText tone="success">{t('volunteer.near')}</StatusText>}
        <WhereAndWhen city={request.city} areas={request.area ? [request.area] : []} times={request.times} />
        <p className="text-sm text-muted">{t('aid.askedOn', { date: formatDate(request.created_at, language) })}</p>
      </div>
      {offering ? (
        <form onSubmit={send} noValidate className="space-y-4 rounded-lg border border-sand-200 bg-sand-50 p-4">
          <TextField label={t('volunteer.words')} hint={t('volunteer.wordsHint')} optional maxLength={300} value={words} onChange={(event) => setWords(event.target.value)} />
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" loading={busy}>
              {t('volunteer.sendOffer')}
            </Button>
            <Button variant="secondary" onClick={() => setOffering(false)} disabled={busy}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <Button onClick={() => setOffering(true)}>{t('volunteer.canHelp')}</Button>
      )}
    </li>
  )
}

/** Where the volunteer offered or gives help. */
function MyHelp({ match, onChanged }: { match: VolunteerMatch; onChanged: Update }) {
  const { t } = useI18n()
  const withdraw = async () => onChanged(await api.withdrawOffer(match.id))
  const { worker } = match
  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-semibold">{worker ? t('volunteer.helping', { name: worker.name }) : t(`helpKind.${match.kind}`)}</p>
        {worker && <p>{t(`helpKind.${match.kind}`)}</p>}
        <WhereAndWhen city={match.city} areas={match.area ? [match.area] : []} times={match.times} />
      </div>
      {match.details && <Quote>{match.details}</Quote>}
      {worker?.phone && <PhoneLink phone={worker.phone} />}
      <SharedCopies files={match.files} />
      <StatusText>{t(worker ? 'volunteer.helpingHint' : 'volunteer.offered')}</StatusText>
      <ConfirmAction
        flush
        label={t(worker ? 'volunteer.leave' : 'volunteer.takeBack')}
        explain={worker ? t('volunteer.leaveAsk') : undefined}
        action={withdraw}
        onDone={() => undefined}
      />
    </li>
  )
}

function Earlier({ matches }: { matches: VolunteerMatch[] }) {
  const { t, language } = useI18n()
  if (matches.length === 0) return null
  return (
    <Disclosure title={t('volunteer.earlier')}>
      <ul className="divide-y divide-sand-200">
        {matches.map((match) => (
          <li key={match.id} className="py-3 first:pt-0 last:pb-0">
            <p className="font-semibold">{t(`helpKind.${match.kind}`)}</p>
            <p className="text-sm text-muted">{formatDate(match.created_at, language)}</p>
            <StatusText>{t(`volunteer.over.${match.status as 'done' | 'declined' | 'ended' | 'withdrawn'}`)}</StatusText>
          </li>
        ))}
      </ul>
    </Disclosure>
  )
}

/** Somebody the team has approved. */
function Active({ home, profile, onChanged }: { home: VolunteerHome; profile: Volunteer; onChanged: Update }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const live = home.matches.filter((match) => match.status === 'offered' || match.status === 'accepted')
  const paused = profile.status === 'paused'
  const pause = async (on: boolean) => {
    const result = await run(() => api.pauseVolunteering(on))
    if (result) onChanged(result)
  }
  return (
    <>
      {live.length > 0 && (
        <Section title={t('volunteer.mine')}>
          <RowList>
            {live.map((match) => (
              <MyHelp key={match.id} match={match} onChanged={onChanged} />
            ))}
          </RowList>
        </Section>
      )}
      {!paused && (
        <Section title={t('volunteer.requests')}>
          {home.open_requests.length === 0 ? (
            <EmptyState title={t('volunteer.nobody')} description={t('volunteer.nobodyHint')} />
          ) : (
            <RowList>
              {home.open_requests.map((request) => (
                <OpenRequest key={request.id} request={request} onChanged={onChanged} />
              ))}
            </RowList>
          )}
        </Section>
      )}
      <Block>
        <Switch label={t('volunteer.pause')} hint={t('volunteer.pauseHint')} checked={paused} disabled={busy} onChange={(on) => void pause(on)} />
        {error && <Alert tone="error">{error}</Alert>}
      </Block>
      <Rules title={t('volunteer.rules')} rules={RULES} />
      <Disclosure title={t('volunteer.details')} summary={t('volunteer.detailsHint')}>
        <DetailsForm saved={profile} button={t('common.save')} onSaved={onChanged} />
      </Disclosure>
      <Earlier matches={home.matches.filter((match) => !live.includes(match))} />
    </>
  )
}

/** Everybody else: offer help, wait for the team, or read why it is not possible. */
function NotActive({ profile, onChanged }: { profile: Volunteer | null; onChanged: Update }) {
  const { t } = useI18n()
  const reason = profile?.decision_reason && <p>{t('volunteer.reason', { reason: profile.decision_reason })}</p>
  if (profile?.status === 'stopped') {
    return (
      <Alert tone="error" title={t('volunteer.stopped')}>
        {reason}
      </Alert>
    )
  }
  if (profile?.status === 'pending') {
    return (
      <>
        <Alert tone="success">{t('volunteer.pending')}</Alert>
        <Rules title={t('volunteer.rules')} rules={RULES} />
        <Disclosure title={t('volunteer.details')} summary={t('volunteer.detailsHint')}>
          <DetailsForm saved={profile} button={t('common.save')} onSaved={onChanged} />
        </Disclosure>
      </>
    )
  }
  return (
    <>
      {profile && (
        <Alert tone="warning" title={t('volunteer.rejected')}>
          {reason}
          <p>{t('volunteer.again')}</p>
        </Alert>
      )}
      <Rules title={t('volunteer.rules')} rules={RULES} />
      <p>{t('volunteer.first')}</p>
      <Block>
        <DetailsForm saved={profile} button={t('volunteer.send')} onSaved={onChanged} />
      </Block>
    </>
  )
}

/** Any account: help workers with papers and forms. */
export function VolunteerPage() {
  const { t } = useI18n()
  const { role } = useAuth()
  const { data, error, loading, reload, setData } = useAsync(api.volunteer)
  // The page this visitor came for is open now.
  useEffect(() => wantsToVolunteer.clear(), [])
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const { profile } = data
  const change = (home: VolunteerHome) => {
    if (home.profile?.status !== profile?.status) window.scrollTo({ top: 0 })
    setData(home)
  }
  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('volunteer.title')} subtitle={t('volunteer.hint')} backTo={role ? profilePath(role) : undefined} />
      {profile?.status === 'active' || profile?.status === 'paused' ? (
        <Active home={data} profile={profile} onChanged={change} />
      ) : (
        <NotActive key={profile?.status} profile={profile} onChanged={change} />
      )}
    </div>
  )
}
