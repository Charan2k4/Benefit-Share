import { useState, type FormEvent } from 'react'
import { Contributions } from '@/assistance/Contributions'
import { Quote } from '@/assistance/HelpParts'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { RowList, Section } from '@/components/ui/Card'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { Disclosure } from '@/components/ui/Disclosure'
import { SelectField, TextField } from '@/components/ui/Field'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { PaymentMethod, SharedAid } from '@/types/api'
import { newClientReference } from '@/utils/clientRef'
import { firstName } from '@/utils/format'
import { formatDate, formatMoney, isPositive, parseAmount, PAYMENT_METHODS, todayIso } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

const formBox = 'space-y-4 rounded-xl border border-sand-200 bg-sand-50 p-4'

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
  const [given, promised, missing] = [isPositive(aid.given), isPositive(aid.promised), isPositive(aid.still_needed)]
  const done = () => {
    setMode(null)
    onChanged()
  }
  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-bold">{t('give.asks', { name: aid.worker_name })}</p>
        <p>
          {t(`aid.${aid.purpose}`)}: {formatMoney(aid.amount, language)}
        </p>
        {aid.open && aid.needed_by && <p className="text-sm text-muted">{t('aid.until', { date: formatDate(aid.needed_by, language) })}</p>}
      </div>
      {aid.message && <Quote>{aid.message}</Quote>}
      <div>
        {given && <StatusText tone="success">{t('give.given', money(aid.given))}</StatusText>}
        {promised && <StatusText tone="success">{t(given ? 'give.more' : 'give.promised', money(aid.promised))}</StatusText>}
        {aid.open && aid.declined && <StatusText>{t('give.declined')}</StatusText>}
        <StatusText>{!aid.open ? t('give.closed') : missing ? t('give.missing', money(aid.still_needed)) : t('give.covered')}</StatusText>
      </div>
      <Contributions items={aid.contributions} viewer="employer" onChanged={onChanged} />

      {mode === 'promise' && <PromiseForm aid={aid} onSaved={done} onCancel={() => setMode(null)} />}
      {mode === 'give' && <GiveForm aid={aid} onSaved={done} onCancel={() => setMode(null)} />}
      {mode === null && (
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
      {mode === null && aid.open && (promised || !aid.declined) && (
        <ConfirmAction
          flush
          label={t(promised ? 'give.takeBack' : 'give.no')}
          explain={t(promised ? 'give.takeBackAsk' : 'give.noAsk', { name })}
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
