import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Contributions } from '@/assistance/Contributions'
import { Quote } from '@/assistance/HelpParts'
import { PURPOSES } from '@/assistance/options'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Choices, ManyChoices } from '@/components/ui/Choices'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { TextAreaField, TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { AidPurpose, AidRequest, AskedHousehold } from '@/types/api'
import { newClientReference } from '@/utils/clientRef'
import { formatDate, formatMoney, isPositive, parseAmount, todayIso } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

/** A home where the worker works now. */
interface Home {
  employmentId: string
  employerId: string
  name: string
}

function AskForm({ homes, purpose: asked, onSent, onCancel }: { homes: Home[]; purpose: AidPurpose | null; onSent: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [purpose, setPurpose] = useState<AidPurpose | null>(asked)
  const [amount, setAmount] = useState('')
  const [chosen, setChosen] = useState<string[]>(homes.length === 1 ? [homes[0].employmentId] : [])
  const [message, setMessage] = useState('')
  const [day, setDay] = useState('')
  const [reference] = useState(newClientReference)
  const [errors, setErrors] = useState<{ purpose?: string; amount?: string; homes?: string }>({})

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const value = parseAmount(amount)
    setErrors({
      purpose: purpose ? undefined : t('plan.choose'),
      amount: value ? undefined : t('salary.invalidAmount'),
      homes: chosen.length > 0 ? undefined : t('aid.homesMissing'),
    })
    if (!purpose || !value || chosen.length === 0) return
    const body = { purpose, amount: value, message: blankToNull(message), needed_by: day || null, employment_ids: chosen, client_reference: reference }
    if (await run(() => api.askForMoney(body))) onSent()
  }

  return (
    <Card>
      <form onSubmit={submit} noValidate className="space-y-5">
        <Choices
          label={t('aid.purpose')}
          options={PURPOSES.map(({ purpose: value, icon }) => ({ value, icon, label: t(`aid.${value}`) }))}
          value={purpose}
          onChange={setPurpose}
          error={errors.purpose}
          twoColumns
        />
        <TextField label={t('aid.amount')} inputMode="decimal" autoComplete="off" maxLength={14} value={amount} onChange={(event) => setAmount(event.target.value)} error={errors.amount} />
        <ManyChoices
          label={t('aid.homes')}
          options={homes.map((home) => ({ value: home.employmentId, label: home.name }))}
          value={chosen}
          onChange={setChosen}
          error={errors.homes}
        />
        <TextAreaField label={t('aid.message')} hint={t('aid.messageHint')} optional maxLength={500} value={message} onChange={(event) => setMessage(event.target.value)} />
        <TextField label={t('aid.neededBy')} type="date" optional min={todayIso()} value={day} onChange={(event) => setDay(event.target.value)} />
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" size="lg" loading={busy}>
            {t('aid.send')}
          </Button>
          <Button variant="secondary" size="lg" onClick={onCancel} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    </Card>
  )
}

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
        {!given && !promised && !home.removed && request.open && <StatusText>{t(home.declined ? 'aid.home.declined' : 'aid.home.waiting')}</StatusText>}
        {home.removed && <StatusText>{t('aid.home.removed')}</StatusText>}
      </div>
      {home.promise_note && <Quote>{home.promise_note}</Quote>}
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
    <div role="group" aria-label={t('aid.askAnother')} className="w-full space-y-3 rounded-xl border border-sand-200 bg-sand-50 p-4">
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

/** "You got ₹1,000 so far. ₹500 is promised. ₹2,500 is still missing." */
function Collected({ request }: { request: AidRequest }) {
  const { t, language } = useI18n()
  const { given, promised, still_needed: missing, open } = request
  if (!isPositive(given) && !isPositive(promised)) return null
  const say = (key: 'aid.got' | 'aid.promised' | 'aid.missing', amount: string) => isPositive(amount) && t(key, { amount: formatMoney(amount, language) })
  const sentences = [say('aid.got', given), say('aid.promised', promised), open && (isPositive(missing) ? say('aid.missing', missing) : t('aid.covered'))]
  return <p className="text-lg font-bold leading-snug">{sentences.filter(Boolean).join(' ')}</p>
}

function RequestText({ request }: { request: AidRequest }) {
  const { t, language } = useI18n()
  return (
    <div>
      <h2 className="text-xl font-bold">
        {t(`aid.${request.purpose}`)}: {formatMoney(request.amount, language)}
      </h2>
      <p className="text-sm text-muted">
        {t('aid.askedOn', { date: formatDate(request.created_at, language) })}
        {request.needed_by && ` · ${t('aid.until', { date: formatDate(request.needed_by, language) })}`}
      </p>
    </div>
  )
}

function OpenRequest({ request, homes, onChanged }: { request: AidRequest; homes: Home[]; onChanged: () => void }) {
  const { t } = useI18n()
  const asked = new Set(request.households.filter((home) => !home.removed).map((home) => home.employer_id))
  return (
    <Card className="space-y-4">
      <RequestText request={request} />
      {request.message && <Quote>{request.message}</Quote>}
      <Collected request={request} />
      <ul className="divide-y divide-sand-200 border-y border-sand-200">
        {request.households.map((home) => (
          <AskedHome key={home.id} request={request} home={home} onChanged={onChanged} />
        ))}
      </ul>
      <AskAnother request={request} homes={homes.filter((home) => !asked.has(home.employerId))} onChanged={onChanged} />
      <ConfirmAction flush label={t('aid.close')} explain={t('aid.closeAsk')} action={() => api.closeMoneyHelp(request.id)} onDone={onChanged} />
    </Card>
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
  const [asking, setAsking] = useState(wanted !== null)
  const [sent, setSent] = useState(false)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [requests, employments] = data
  const homes = employments.flatMap(({ id, status, employer }) =>
    status === 'active' && employer ? [{ employmentId: id, employerId: employer.id, name: employer.household_name ?? employer.full_name }] : [],
  )
  const open = requests.filter((request) => request.open)
  const closed = requests.filter((request) => !request.open)

  const ask = () => {
    setSent(false)
    setAsking(true)
  }
  const done = () => {
    setAsking(false)
    setSent(true)
    reload()
    window.scrollTo({ top: 0 })
  }
  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('aid.title')} subtitle={t('aid.hint')} backTo="/worker/help" />
      {sent && <Alert tone="success">{t('aid.sent')}</Alert>}
      {homes.length === 0 ? (
        requests.length === 0 && <EmptyState title={t('aid.noHomes')} description={t('aid.noHomesHint')} />
      ) : asking ? (
        <AskForm homes={homes} purpose={wanted} onSent={done} onCancel={() => setAsking(false)} />
      ) : (
        <Button size="lg" variant={open.length > 0 ? 'secondary' : 'primary'} className="w-full sm:w-auto" onClick={ask}>
          {t('aid.ask')}
        </Button>
      )}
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
