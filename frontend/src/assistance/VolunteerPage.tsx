import { useEffect, useState, type FormEvent } from 'react'
import { Quote, Rules, WhereAndWhen } from '@/assistance/HelpParts'
import { VolunteerDetailsForm } from '@/assistance/VolunteerDetailsForm'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, RowList, Section } from '@/components/ui/Section'

import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { TextField } from '@/components/ui/Field'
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
import type { OpenPaperHelp, Volunteer, VolunteerDetails, VolunteerHome, VolunteerMatch } from '@/types/api'
import { formatDate } from '@/utils/money'

import { wantsToVolunteer } from '@/utils/remember'
import { profilePath } from '@/utils/roles'
import { blankToNull } from '@/utils/validation'

type Update = (home: VolunteerHome) => void

function SavedDetails({ profile, button, onChanged }: { profile: Volunteer | null; button: string; onChanged: Update }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [done, setDone] = useState(false)
  const save = async (details: VolunteerDetails) => {
    const home = await run(() => api.saveVolunteer(details))
    if (!home) return
    setDone(true)
    onChanged(home)
  }
  return (
    <VolunteerDetailsForm
      saved={profile}
      button={button}
      busy={busy}
      error={error}
      onSubmit={(details) => void save(details)}
      onChange={() => setDone(false)}
      after={done && <Alert tone="success">{t('profile.saved')}</Alert>}
    />
  )
}

const RULES: TranslationKey[] = ['volunteer.rule1', 'volunteer.rule2', 'volunteer.rule3']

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
        <SavedDetails profile={profile} button={t('common.save')} onChanged={onChanged} />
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
        <Alert title={t('volunteer.pendingTitle')}>{t('volunteer.pending')}</Alert>
        <Rules title={t('volunteer.rules')} rules={RULES} />
        <Disclosure title={t('volunteer.details')} summary={t('volunteer.detailsHint')}>
          <SavedDetails profile={profile} button={t('common.save')} onChanged={onChanged} />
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
        <SavedDetails profile={profile} button={t('volunteer.send')} onChanged={onChanged} />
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
      {/* For an account that is only for volunteering, this page is Home. */}
      <PageTitle title={t('volunteer.title')} subtitle={t('volunteer.hint')} backTo={role && role !== 'volunteer' ? profilePath(role) : undefined} />
      {profile?.status === 'active' || profile?.status === 'paused' ? (
        <Active home={data} profile={profile} onChanged={change} />
      ) : (
        <NotActive key={profile?.status} profile={profile} onChanged={change} />
      )}
    </div>
  )
}
