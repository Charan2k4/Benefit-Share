import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AidFacts } from '@/assistance/AidFacts'
import { AskForHelp, type Home } from '@/assistance/AskForHelp'
import { Contributions } from '@/assistance/Contributions'
import { Quote } from '@/assistance/HelpParts'
import { PURPOSES } from '@/assistance/options'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { Block } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText, type StatusTone } from '@/components/ui/Status'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { AidRequest, AidState, AskedHousehold } from '@/types/api'
import { formatDate, formatMoney, isPositive } from '@/utils/money'

/** What one home answered. */
function AskedHome({ request, home, onChanged }: { request: AidRequest; home: AskedHousehold; onChanged: () => void }) {
  const { t, language } = useI18n()
  const given = isPositive(home.given)
  const promised = isPositive(home.promised)
  const money = (value: string) => ({ amount: formatMoney(value, language) })
  return (
    <li className="space-y-2 py-4">
      <div>
        <p className="font-semibold">{home.name}</p>
        {given && <StatusText tone="success">{t('aid.home.given', money(home.given))}</StatusText>}
        {promised && <StatusText tone="success">{t(given ? 'aid.home.more' : 'aid.home.promised', money(home.promised))}</StatusText>}
        {home.offered && !promised && <StatusText tone="success">{t('aid.home.offered')}</StatusText>}
        {!given && !home.offered && !home.removed && request.open && <StatusText>{t(home.declined ? 'aid.home.declined' : 'aid.home.waiting')}</StatusText>}
        {home.removed && <StatusText>{t('aid.home.removed')}</StatusText>}
      </div>
      {home.promise_note && <Quote>{home.promise_note}</Quote>}
      {home.files.length > 0 && (
        <p className="text-sm">
          {t('aid.home.files', { count: home.files.length })} <TextLink to="/worker/help/copies">{t('files.title')}</TextLink>
        </p>
      )}
      <Contributions items={home.contributions} viewer="worker" onChanged={onChanged} />
      {request.open && !home.removed && (
        <ConfirmAction flush label={t('aid.home.stop')} explain={t('aid.home.stopAsk')} action={() => api.stopAskingHome(request.id, home.id)} onDone={onChanged} />
      )}
    </li>
  )
}

function AskAnother({ request, homes, onChanged }: { request: AidRequest; homes: Home[]; onChanged: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [open, setOpen] = useState(false)
  if (homes.length === 0) return null
  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t('aid.askAnother')}
      </Button>
    )
  }
  const ask = async (home: Home) => {
    if (!(await run(() => api.askAnotherHome(request.id, home.employmentId)))) return
    setOpen(false)
    onChanged()
  }
  return (
    <div role="group" aria-label={t('aid.askAnother')} className="w-full space-y-3 rounded-lg border border-sand-200 bg-sand-50 p-4">
      {homes.map((home) => (
        <Button key={home.employmentId} variant="secondary" className="w-full" onClick={() => void ask(home)} loading={busy}>
          {home.name}
        </Button>
      ))}
      {error && <Alert tone="error">{error}</Alert>}
      <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
        {t('common.cancel')}
      </Button>
    </div>
  )
}

/**
 * "You got ₹1,000 so far. ₹500 is promised. ₹2,500 is still missing." What
 * was promised, what a home wrote down and what the worker really got are
 * three different things and never added up.
 */
function Collected({ request }: { request: AidRequest }) {
  const { t, language } = useI18n()
  const { given, received, promised, still_needed: missing, open } = request
  if (!isPositive(given) && !isPositive(promised)) return null
  const say = (key: 'aid.got' | 'aid.unchecked' | 'aid.promised' | 'aid.missing', amount: string | number | null) =>
    Number(amount) > 0 && t(key, { amount: formatMoney(amount, language) })
  const sentences = [
    say('aid.got', received),
    say('aid.unchecked', Number(given) - Number(received)),
    say('aid.promised', promised),
    open && missing !== null && (isPositive(missing) ? say('aid.missing', missing) : t('aid.covered')),
  ]
  return <p className="text-lg font-semibold leading-snug">{sentences.filter(Boolean).join(' ')}</p>
}

const STATE_TONE: Record<AidState, StatusTone> = { draft: 'neutral', shared: 'warning', offered: 'success', partly: 'success', received: 'success', closed: 'neutral' }

function RequestText({ request }: { request: AidRequest }) {
  const { t, language } = useI18n()
  return (
    <div className="space-y-1">
      <StatusText tone={STATE_TONE[request.state]}>{t(`aid.state.${request.state}`)}</StatusText>
      <AidFacts {...request} />
      <p className="text-sm text-muted">{t('aid.askedOn', { date: formatDate(request.shared_at ?? request.created_at, language) })}</p>
    </div>
  )
}

/** Written, but nobody else has seen it. */
function Draft({ request, onOpen, onChanged }: { request: AidRequest; onOpen: () => void; onChanged: () => void }) {
  const { t } = useI18n()
  return (
    <Block className="space-y-3">
      <StatusText>{t('aid.draftSays')}</StatusText>
      <AidFacts {...request} />
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={onOpen}>{t('aid.draftOpen')}</Button>
        <ConfirmAction label={t('aid.draftDelete')} action={() => api.deleteDraft(request.id)} onDone={onChanged} />
      </div>
    </Block>
  )
}

function OpenRequest({ request, homes, onChanged }: { request: AidRequest; homes: Home[]; onChanged: () => void }) {
  const { t } = useI18n()
  const asked = new Set(request.households.filter((home) => !home.removed).map((home) => home.employer_id))
  return (
    <Block className="space-y-4">
      <RequestText request={request} />
      <Collected request={request} />
      <ul className="divide-y divide-sand-200 border-y border-sand-200">
        {request.households.map((home) => (
          <AskedHome key={home.id} request={request} home={home} onChanged={onChanged} />
        ))}
      </ul>
      <AskAnother request={request} homes={homes.filter((home) => !asked.has(home.employerId))} onChanged={onChanged} />
      <TextLink to="/worker/help/copies">{t('aid.shareCopy')}</TextLink>
      <ConfirmAction flush label={t('aid.close')} explain={t('aid.closeAsk')} action={() => api.closeMoneyHelp(request.id)} onDone={onChanged} />
    </Block>
  )
}

/** Closed: only what was really given still matters. */
function ClosedRequest({ request, onChanged }: { request: AidRequest; onChanged: () => void }) {
  const homes = request.households.filter((home) => home.contributions.length > 0)
  return (
    <li className="space-y-3 py-4 first:pt-0 last:pb-0">
      <RequestText request={request} />
      <Collected request={request} />
      {homes.length > 0 && (
        <ul className="divide-y divide-sand-200">
          {homes.map((home) => (
            <AskedHome key={home.id} request={request} home={home} onChanged={onChanged} />
          ))}
        </ul>
      )}
    </li>
  )
}

const toCheck = (request: AidRequest) => request.households.some((home) => home.contributions.some((item) => item.worker_status === 'pending' && !item.voided_at))

const load = () => Promise.all([api.moneyHelp(), api.workerEmployments()])

/** Worker: ask chosen homes for help with money, and see who gives what. */
export function MoneyHelpPage() {
  const { t } = useI18n()
  const [params] = useSearchParams()
  const wanted = PURPOSES.find(({ purpose }) => purpose === params.get('for'))?.purpose ?? null
  const { data, error, loading, reload } = useAsync(load)
  /** The form is open: for a new request, or for one that was saved. */
  const [writing, setWriting] = useState<AidRequest | 'new' | null>(wanted === null ? null : 'new')
  const [result, setResult] = useState<'shared' | 'saved' | null>(null)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [requests, employments] = data
  const homes = employments.flatMap(({ id, status, employer }) =>
    status === 'active' && employer ? [{ employmentId: id, employerId: employer.id, name: employer.household_name ?? employer.full_name }] : [],
  )
  const open = requests.filter((request) => request.open)
  const drafts = requests.filter((request) => request.state === 'draft')
  const closed = requests.filter((request) => request.state === 'closed')

  const write = (request: AidRequest | 'new') => {
    setResult(null)
    setWriting(request)
    window.scrollTo({ top: 0 })
  }
  const done = (what: 'shared' | 'saved') => {
    setWriting(null)
    setResult(what)
    reload()
    window.scrollTo({ top: 0 })
  }
  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('aid.title')} subtitle={t('aid.hint')} backTo="/worker/help/money" />
      {result && <Alert tone="success">{t(result === 'shared' ? 'aid.sent' : 'aid.saved')}</Alert>}
      {homes.length === 0 ? (
        requests.length === 0 && <EmptyState title={t('aid.noHomes')} description={t('aid.noHomesHint')} />
      ) : writing ? (
        <AskForHelp homes={homes} draft={writing === 'new' ? null : writing} purpose={wanted} onDone={done} onCancel={() => setWriting(null)} />
      ) : (
        <Button size="lg" variant={open.length > 0 ? 'secondary' : 'primary'} className="w-full sm:w-auto" onClick={() => write('new')}>
          {t('aid.ask')}
        </Button>
      )}
      {!writing && drafts.map((request) => <Draft key={request.id} request={request} onOpen={() => write(request)} onChanged={reload} />)}
      {open.map((request) => (
        <OpenRequest key={request.id} request={request} homes={homes} onChanged={reload} />
      ))}
      {closed.length > 0 && (
        <Disclosure title={t('aid.older')} open={closed.some(toCheck) || undefined}>
          <ul className="divide-y divide-sand-200">
            {closed.map((request) => (
              <ClosedRequest key={request.id} request={request} onChanged={reload} />
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  )
}
