import { useState, type FormEvent, type ReactNode } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, RowList, Section } from '@/components/ui/Section'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { Disclosure } from '@/components/ui/Disclosure'
import { SelectField, TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { Amount } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { Tips } from '@/plan/Tips'
import { api } from '@/services/api'
import type { Savings, SavingsEntry, SavingsGoal } from '@/types/api'
import { newClientReference } from '@/utils/clientRef'
import { currentMonth, formatDate, formatMoney, isPositive, parseAmount, todayIso } from '@/utils/money'

type Direction = 'put_in' | 'take_out'
const NO_GOAL = ''

function MoveForm({ direction, savings, onSaved, onCancel }: { direction: Direction; savings: Savings; onSaved: () => void; onCancel: () => void }) {
  const { t, language } = useI18n()
  const goals = direction === 'put_in' ? savings.goals : savings.goals.filter((goal) => isPositive(goal.saved))
  const withoutGoal = direction === 'put_in' || isPositive(savings.without_goal)
  const [goal, setGoal] = useState(withoutGoal ? NO_GOAL : (goals[0]?.id ?? NO_GOAL))
  const [amount, setAmount] = useState('')
  const [day, setDay] = useState(todayIso())
  const [errors, setErrors] = useState<{ amount?: string; day?: string }>({})
  const [reference] = useState(newClientReference)
  const { busy, error, run } = useSubmit()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const value = parseAmount(amount)
    setErrors({ amount: value ? undefined : t('salary.invalidAmount'), day: day ? undefined : t('plan.dayMissing') })
    if (!value || !day) return
    const body = { direction, amount: value, entry_date: day, goal_id: goal || null, client_reference: reference }
    if (await run(async () => (await api.addSavings(body), true))) onSaved()
  }
  const name = (label: string, saved: string) => (direction === 'put_in' ? label : `${label} (${formatMoney(saved, language)})`)
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('plan.amount')} inputMode="decimal" autoComplete="off" maxLength={14} value={amount} onChange={(event) => setAmount(event.target.value)} error={errors.amount} />
        <TextField label={t('plan.day')} type="date" max={todayIso()} value={day} onChange={(event) => setDay(event.target.value)} error={errors.day} />
      </div>
      {goals.length > 0 && (
        <SelectField
          label={t(direction === 'put_in' ? 'savings.which' : 'savings.from')}
          value={goal}
          onChange={(event) => setGoal(event.target.value)}
          options={[
            ...(withoutGoal ? [{ value: NO_GOAL, label: name(t('savings.withoutGoal'), savings.without_goal) }] : []),
            ...goals.map((item) => ({ value: item.id, label: name(item.name, item.saved) })),
          ]}
        />
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="lg" loading={busy}>
          {t('common.save')}
        </Button>
        <Button variant="secondary" size="lg" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

function GoalForm({ goal, onSaved, children }: { goal?: SavingsGoal; onSaved: () => void; children?: ReactNode }) {
  const { t } = useI18n()
  const [name, setName] = useState(goal?.name ?? '')
  const [amount, setAmount] = useState(goal ? String(Number(goal.target_amount)) : '')
  const [until, setUntil] = useState(goal?.target_date ?? '')
  const [errors, setErrors] = useState<{ name?: string; amount?: string }>({})
  const { busy, error, run } = useSubmit()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const value = parseAmount(amount)
    const nameFits = name.trim().length >= 2
    setErrors({ name: nameFits ? undefined : t('savings.goalNameShort'), amount: value ? undefined : t('salary.invalidAmount') })
    if (!value || !nameFits) return
    const body = { name: name.trim(), target_amount: value, target_date: until || null }
    if (await run(async () => (await (goal ? api.changeGoal(goal.id, body) : api.addGoal(body)), true))) onSaved()
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <TextField label={t('savings.goalName')} maxLength={60} value={name} onChange={(event) => setName(event.target.value)} error={errors.name} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('savings.goalAmount')} inputMode="decimal" autoComplete="off" maxLength={14} value={amount} onChange={(event) => setAmount(event.target.value)} error={errors.amount} />
        <TextField label={t('savings.goalDate')} type="date" optional min={todayIso()} value={until} onChange={(event) => setUntil(event.target.value)} />
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy}>
          {t('common.save')}
        </Button>
        {children}
      </div>
    </form>
  )
}

function Goal({ goal, onChanged }: { goal: SavingsGoal; onChanged: () => void }) {
  const { t, language } = useI18n()
  const [changing, setChanging] = useState(false)
  const share = Math.min(Number(goal.saved) / Number(goal.target_amount), 1)
  const progress = t('savings.progress', { saved: formatMoney(goal.saved, language), target: formatMoney(goal.target_amount, language) })
  return (
    <li className="space-y-3 py-4">
      <div className="space-y-1.5">
        <p className="font-semibold">{goal.name}</p>
        <div role="img" aria-label={progress} className="h-3 overflow-hidden rounded-full bg-brand-100">
          <div className="h-full rounded-full bg-money-in" style={{ width: `${(share * 100).toFixed(1)}%` }} />
        </div>
        <p>{progress}</p>
        {goal.reached ? (
          <StatusText tone="success">{t('savings.reached')}</StatusText>
        ) : (
          goal.target_date && <p className="text-sm text-muted">{t('savings.until', { date: formatDate(goal.target_date, language) })}</p>
        )}
      </div>
      {changing ? (
        <GoalForm goal={goal} onSaved={onChanged}>
          <Button variant="secondary" onClick={() => setChanging(false)}>
            {t('common.cancel')}
          </Button>
        </GoalForm>
      ) : (
        <div className="flex flex-wrap gap-x-2">
          <Button variant="ghost" className="-ml-5" onClick={() => setChanging(true)}>
            {t('common.change')}
          </Button>
          <ConfirmAction label={t('savings.closeGoal')} explain={t('savings.closeAsk')} action={() => api.closeGoal(goal.id)} onDone={onChanged} />
        </div>
      )}
    </li>
  )
}

function EntryRow({ entry, goalName, onChanged }: { entry: SavingsEntry; goalName?: string; onChanged: () => void }) {
  const { t, language } = useI18n()
  const putIn = Number(entry.amount) > 0
  return (
    <li className="py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">{t(putIn ? 'savings.putIn' : 'savings.takeOut')}</p>
          <p className="text-sm text-muted">
            {formatDate(entry.entry_date, language)}
            {goalName && ` · ${goalName}`}
          </p>
        </div>
        <p className="whitespace-nowrap font-semibold">
          {putIn ? '+ ' : '− '}
          <Amount value={Math.abs(Number(entry.amount))} />
        </p>
      </div>
      <ConfirmAction flush label={t('savings.remove')} action={() => api.deleteSavings(entry.id)} onDone={onChanged} />
    </li>
  )
}

/** Worker: money put aside and what it is for. Only a list, no money is moved. */
export function SavingsPage() {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.moneyPlan(currentMonth()))
  const [moving, setMoving] = useState<Direction | null>(null)
  // A new version closes every open form.
  const [version, setVersion] = useState(0)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const { savings } = data
  const tips = data.suggestions.filter((tip) => tip.code.startsWith('reserve') || tip.code === 'goal_each_month')
  const nameOf = new Map(savings.goals.map((goal) => [goal.id, goal.name]))
  const changed = () => {
    setMoving(null)
    setVersion(version + 1)
    reload()
  }
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('savings.title')} subtitle={t('plan.private')} backTo="/worker/help/money" />
      <Block className="space-y-5">
        <div>
          <p className="text-2xl font-semibold leading-snug">
            {isPositive(savings.total) ? t('savings.total', { amount: formatMoney(savings.total, language) }) : t('savings.none')}
          </p>
          <p className="mt-1 text-sm text-muted">{t('savings.onlyAList')}</p>
        </div>
        {moving ? (
          <div className="border-t border-sand-200 pt-5">
            <h2 className="mb-4 text-xl font-semibold">{t(moving === 'put_in' ? 'savings.putIn' : 'savings.takeOut')}</h2>
            <MoveForm key={moving} direction={moving} savings={savings} onSaved={changed} onCancel={() => setMoving(null)} />
          </div>
        ) : (
          <div className="flex flex-wrap gap-3">
            <Button size="lg" className="w-full sm:w-auto" onClick={() => setMoving('put_in')}>
              {t('savings.putIn')}
            </Button>
            {isPositive(savings.total) && (
              <Button size="lg" variant="secondary" className="w-full sm:w-auto" onClick={() => setMoving('take_out')}>
                {t('savings.takeOut')}
              </Button>
            )}
          </div>
        )}
      </Block>

      <Section title={t('savings.goals')}>
        {savings.goals.length === 0 ? (
          <p className="text-muted">{t('savings.goalsNone')}</p>
        ) : (
          <RowList>
            {savings.goals.map((goal) => (
              <Goal key={`${goal.id}-${version}`} goal={goal} onChanged={changed} />
            ))}
          </RowList>
        )}
        <Disclosure key={version} title={t('savings.addGoal')}>
          <GoalForm onSaved={changed} />
        </Disclosure>
      </Section>

      {tips.length > 0 && (
        <Section title={t('plan.tips')} description={t('plan.tipsHint')}>
          <Tips tips={tips} />
        </Section>
      )}

      {savings.entries.length > 0 && (
        <Section title={t('savings.last')}>
          <RowList>
            {savings.entries.map((entry) => (
              <EntryRow key={entry.id} entry={entry} goalName={entry.goal_id ? nameOf.get(entry.goal_id) : undefined} onChanged={changed} />
            ))}
          </RowList>
        </Section>
      )}
    </div>
  )
}
