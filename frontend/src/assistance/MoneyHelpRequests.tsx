import { useState, type FormEvent } from 'react'
import { AidFacts } from '@/assistance/AidFacts'
import { Contributions } from '@/assistance/Contributions'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { RowList, Section } from '@/components/ui/Section'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { Disclosure } from '@/components/ui/Disclosure'
import { SelectField, TextField } from '@/components/ui/Field'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { SharedCopies } from '@/files/SharedCopies'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { PaymentMethod, SharedAid } from '@/types/api'
import { newClientReference } from '@/utils/clientRef'
import { firstName } from '@/utils/format'
import { formatMoney, isPositive, parseAmount, PAYMENT_METHODS, todayIso } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

const formBox = 'space-y-4 border-l-2 border-brand-700 pl-4'

function FormButtons({ label, busy, onCancel }: { label: string; busy: boolean; onCancel: () => void }) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap gap-3">
      <Button type="submit" loading={busy}>
        {label}
      </Button>
      <Button variant="secondary" onClick={onCancel} disabled={busy}>
        {t('common.cancel')}
      </Button>
    </div>
  )
}

interface FormProps {
  aid: SharedAid
  onSaved: () => void
  onCancel: () => void
}

function PromiseForm({ aid, onSaved, onCancel }: FormProps) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const possible = Number(aid.still_needed) + Number(aid.promised)
  const [amount, setAmount] = useState(isPositive(aid.promised) ? String(Number(aid.promised)) : '')
  const [words, setWords] = useState(aid.promise_note ?? '')
  const [invalid, setInvalid] = useState<string>()
  const name = firstName(aid.worker_name)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const value = parseAmount(amount)
    const problem = !value ? t('salary.invalidAmount') : Number(value) > possible ? t('give.howMuchHint', { amount: formatMoney(possible, language) }) : undefined
    setInvalid(problem)
    if (!value || problem) return
    if (await run(() => api.promiseMoney(aid.id, { amount: value, note: blankToNull(words) }))) onSaved()
  }
  return (
    <form onSubmit={submit} noValidate className={formBox}>
      <TextField
        label={t('give.howMuch')}
        hint={t('give.howMuchHint', { amount: formatMoney(possible, language) })}
        inputMode="decimal"
        autoComplete="off"
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        error={invalid}
      />
      <TextField label={t('give.words', { name })} optional maxLength={300} value={words} onChange={(event) => setWords(event.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <FormButtons label={t('give.tell', { name })} busy={busy} onCancel={onCancel} />
    </form>
  )
}

/** Help that is not money: the household writes what it can do. */
function OfferForm({ aid, onSaved, onCancel }: FormProps) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [words, setWords] = useState(aid.promise_note ?? '')
  const [missing, setMissing] = useState(false)
  const name = firstName(aid.worker_name)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const note = blankToNull(words)
    setMissing(!note)
    if (note && (await run(() => api.promiseMoney(aid.id, { amount: null, note })))) onSaved()
  }
  return (
    <form onSubmit={submit} noValidate className={formBox}>
      <TextField label={t('give.howHelp')} maxLength={300} value={words} onChange={(event) => setWords(event.target.value)} error={missing ? t('validation.required') : undefined} />
      {error && <Alert tone="error">{error}</Alert>}
      <FormButtons label={t('give.tell', { name })} busy={busy} onCancel={onCancel} />
    </form>
  )
}

function GiveForm({ aid, onSaved, onCancel }: FormProps) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [reference] = useState(newClientReference)
  const [amount, setAmount] = useState(isPositive(aid.promised) ? String(Number(aid.promised)) : '')
  const [day, setDay] = useState(todayIso())
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<{ amount?: string; day?: string }>({})

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const value = parseAmount(amount)
    setErrors({ amount: value ? undefined : t('salary.invalidAmount'), day: day ? undefined : t('plan.dayMissing') })
    if (!value || !day) return
    const body = { amount: value, given_on: day, payment_method: method, note: blankToNull(note), client_reference: reference }
    if (await run(() => api.recordContribution(aid.id, body))) onSaved()
  }
  return (
    <form onSubmit={submit} noValidate className={formBox}>
      <p>{t('give.afterwards', { name: firstName(aid.worker_name) })}</p>
      <TextField label={t('give.amount')} inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} error={errors.amount} />
      <TextField label={t('give.day')} type="date" max={todayIso()} value={day} onChange={(event) => setDay(event.target.value)} error={errors.day} />
      <SelectField
        label={t('give.how')}
        value={method}
        onChange={(event) => setMethod(event.target.value as PaymentMethod)}
        options={PAYMENT_METHODS.map((value) => ({ value, label: t(`method.${value}`) }))}
      />
      <TextField label={t('common.notes')} optional maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <FormButtons label={t('common.save')} busy={busy} onCancel={onCancel} />
    </form>
  )
}

function Aid({ aid, onChanged }: { aid: SharedAid; onChanged: () => void }) {
  const { t, language } = useI18n()
  const [mode, setMode] = useState<null | 'promise' | 'give'>(null)
  const money = (value: string) => ({ amount: formatMoney(value, language) })
  const name = firstName(aid.worker_name)
  const isMoney = aid.kind !== 'other'
  const [given, promised, missing] = [isPositive(aid.given), isPositive(aid.promised), isPositive(aid.still_needed)]
  const done = () => {
    setMode(null)
    onChanged()
  }
  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-semibold">{t('give.asks', { name: aid.worker_name })}</p>
        <AidFacts {...aid} needed_by={aid.open ? aid.needed_by : null} />
        {aid.kind === 'loan' && aid.open && <p className="mt-2 text-sm text-muted">{t('give.loanHint')}</p>}
      </div>
      <SharedCopies files={aid.files} />
      <div>
        {given && <StatusText tone="success">{t('give.given', money(aid.given))}</StatusText>}
        {promised && <StatusText tone="success">{t(given ? 'give.more' : 'give.promised', money(aid.promised))}</StatusText>}
        {!isMoney && aid.offered && <StatusText tone="success">{t('give.offered', { note: aid.promise_note ?? '' })}</StatusText>}
        {aid.open && aid.declined && <StatusText>{t('give.declined')}</StatusText>}
        {!aid.open && <StatusText>{t('give.closed')}</StatusText>}
        {aid.open && aid.still_needed !== null && <StatusText>{missing ? t('give.missing', money(aid.still_needed)) : t('give.covered')}</StatusText>}
      </div>
      <Contributions items={aid.contributions} viewer="employer" onChanged={onChanged} />

      {mode === 'promise' && (isMoney ? <PromiseForm aid={aid} onSaved={done} onCancel={() => setMode(null)} /> : <OfferForm aid={aid} onSaved={done} onCancel={() => setMode(null)} />)}
      {mode === 'give' && <GiveForm aid={aid} onSaved={done} onCancel={() => setMode(null)} />}
      {mode === null && !isMoney && aid.open && (
        <Button variant={aid.offered ? 'secondary' : 'primary'} onClick={() => setMode('promise')}>
          {t(aid.offered ? 'give.changeOffer' : 'give.want')}
        </Button>
      )}
      {mode === null && isMoney && (
        <div className="flex flex-wrap gap-3">
          {aid.open && missing && !promised && <Button onClick={() => setMode('promise')}>{t('give.want')}</Button>}
          <Button variant={promised ? 'primary' : 'secondary'} onClick={() => setMode('give')}>
            {t('give.gave')}
          </Button>
          {promised && (
            <Button variant="secondary" onClick={() => setMode('promise')}>
              {t('give.change')}
            </Button>
          )}
        </div>
      )}
      {mode === null && aid.open && (aid.offered || !aid.declined) && (
        <ConfirmAction
          flush
          label={t(aid.offered ? 'give.takeBack' : 'give.no')}
          explain={t(aid.offered ? 'give.takeBackAsk' : 'give.noAsk', { name })}
          action={() => api.declineMoneyHelp(aid.id)}
          onDone={onChanged}
        />
      )}
    </li>
  )
}

/** Employer: workers who asked this household for help. Voluntary, and apart from the salary. */
export function MoneyHelpRequests({ requests, onChanged }: { requests: SharedAid[]; onChanged: () => void }) {
  const { t } = useI18n()
  const open = requests.filter((aid) => aid.open)
  const closed = requests.filter((aid) => !aid.open)
  return (
    <>
      {open.length > 0 && (
        <Section title={t('give.title')} description={t('give.hint')}>
          <RowList>
            {open.map((aid) => (
              <Aid key={aid.id} aid={aid} onChanged={onChanged} />
            ))}
          </RowList>
        </Section>
      )}
      {closed.length > 0 && (
        <Disclosure title={t('give.older')} summary={t('give.title')}>
          <ul className="-my-4 divide-y divide-sand-200">
            {closed.map((aid) => (
              <Aid key={aid.id} aid={aid} onChanged={onChanged} />
            ))}
          </ul>
        </Disclosure>
      )}
    </>
  )
}
