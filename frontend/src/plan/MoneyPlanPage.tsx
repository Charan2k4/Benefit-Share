import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, RowList, Section } from '@/components/ui/Section'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { Spinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { Amount } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import type { TranslationKey } from '@/i18n'
import { Bar, SixMonths } from '@/plan/Bars'
import { EntryForm } from '@/plan/EntryForm'
import { Tips } from '@/plan/Tips'
import { api } from '@/services/api'
import type { EntryKind, MoneyEntry, MoneyPlan } from '@/types/api'
import { currentMonth, formatMoney, formatMonth, formatWeekday, isPositive } from '@/utils/money'
import { MonthNav } from '@/workdays/MonthParts'

/** The month in one sentence, and the two numbers behind it. */
function Balance({ plan }: { plan: MoneyPlan }) {
  const { t, language } = useI18n()
  const left = Number(plan.left)
  const vars = { amount: formatMoney(Math.abs(left), language), month: formatMonth(plan.month, language) }
  if (!isPositive(plan.income.total) && !isPositive(plan.expenses.total)) return <p className="text-xl font-semibold">{t('plan.empty', vars)}</p>
  const sentence = left < 0 ? 'plan.over' : left === 0 ? 'plan.even' : plan.month === currentMonth() ? 'plan.leftNow' : 'plan.leftThen'
  const largest = Math.max(Number(plan.income.total), Number(plan.expenses.total))
  return (
    <div className="space-y-3">
      <p className="text-2xl font-semibold leading-snug">{t(sentence, vars)}</p>
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1">
        <dt className="text-muted">{t('plan.in')}</dt>
        <dd>
          <Bar amount={plan.income.total} largest={largest} tone="in" strong />
        </dd>
        <dt className="text-muted">{t('plan.out')}</dt>
        <dd>
          <Bar amount={plan.expenses.total} largest={largest} tone="out" strong />
        </dd>
      </dl>
    </div>
  )
}

function AmountRow({ label, amount }: { label: string; amount: string }) {
  return (
    <li className="flex items-baseline justify-between gap-3 py-3">
      <span className="min-w-0">{label}</span>
      <Amount value={amount} className="whitespace-nowrap font-semibold" />
    </li>
  )
}

function EntryRow({ entry, month, onChanged }: { entry: MoneyEntry; month: string; onChanged: () => void }) {
  const { t, language } = useI18n()
  const [changing, setChanging] = useState(false)
  return (
    <li className="py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">{t(`${entry.kind}.${entry.category}` as TranslationKey)}</p>
          <p className="text-sm text-muted">
            {formatWeekday(entry.entry_date, language)}
            {entry.note && ` · ${entry.note}`}
          </p>
        </div>
        <p className="whitespace-nowrap font-semibold">
          {entry.kind === 'income' ? '+ ' : '− '}
          <Amount value={entry.amount} />
        </p>
      </div>
      {changing ? (
        <div className="mt-3">
          <EntryForm kind={entry.kind} month={month} entry={entry} onSaved={onChanged} onCancel={() => setChanging(false)}>
            <ConfirmAction label={t('common.delete')} explain={t('plan.deleteAsk')} action={() => api.deleteMoneyEntry(entry.id)} onDone={onChanged} />
          </EntryForm>
        </div>
      ) : (
        <Button variant="ghost" className="-ml-5" onClick={() => setChanging(true)}>
          {t('common.change')}
        </Button>
      )}
    </li>
  )
}

function Month({ month, onOpen }: { month: string; onOpen: (month: string) => void }) {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.moneyPlan(month))
  const [adding, setAdding] = useState<EntryKind | null>(null)
  const [saved, setSaved] = useState(false)
  // A new version of the list closes every open form.
  const [version, setVersion] = useState(0)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />

  const add = (kind: EntryKind) => {
    setSaved(false)
    setAdding(kind)
  }
  const changed = () => {
    setAdding(null)
    setSaved(true)
    setVersion(version + 1)
    reload()
  }
  const { income, expenses } = data
  const mostSpent = Math.max(0, ...expenses.categories.map(({ amount }) => Number(amount)))
  return (
    <div className="space-y-8">
      <Block className="space-y-5">
        <Balance plan={data} />
        {saved && <Alert tone="success">{t('plan.saved')}</Alert>}
        {adding ? (
          <div className="border-t border-sand-200 pt-5">
            <EntryForm key={adding} kind={adding} month={month} onSaved={changed} onCancel={() => setAdding(null)} />
          </div>
        ) : (
          month <= currentMonth() && (
            <div className="flex flex-wrap gap-3">
              <Button size="lg" className="w-full sm:w-auto" onClick={() => add('expense')}>
                {t('plan.addExpense')}
              </Button>
              <Button size="lg" variant="secondary" className="w-full sm:w-auto" onClick={() => add('income')}>
                {t('plan.addIncome')}
              </Button>
            </div>
          )
        )}
      </Block>

      {(isPositive(income.total) || isPositive(income.waiting) || isPositive(income.disputed)) && (
        <Section title={t('plan.incomeTitle')}>
          <RowList>
            {income.households.map((home) => (
              <AmountRow key={home.employment_id} label={home.name} amount={home.amount} />
            ))}
            {isPositive(income.help) && <AmountRow label={t('plan.help')} amount={income.help} />}
            {isPositive(income.other) && <AmountRow label={t('plan.otherIncome')} amount={income.other} />}
          </RowList>
          {isPositive(income.waiting) && <p className="font-medium text-terracotta-800">{t('plan.waiting', { amount: formatMoney(income.waiting, language) })}</p>}
          {isPositive(income.disputed) && <p className="font-medium text-terracotta-800">{t('plan.disputed', { amount: formatMoney(income.disputed, language) })}</p>}
          <p className="text-sm text-muted">{t('plan.byDay')}</p>
        </Section>
      )}

      {expenses.categories.length > 0 && (
        <Section title={t('plan.expensesTitle')}>
          <RowList>
            {expenses.categories.map(({ category, amount }) => (
              <li key={category} className="py-3">
                <p>{t(`expense.${category}`)}</p>
                <Bar amount={amount} largest={mostSpent} tone="out" strong />
              </li>
            ))}
          </RowList>
        </Section>
      )}

      <Section title={t('plan.entries')}>
        {data.entries.length === 0 ? (
          <p className="text-muted">{t('plan.entriesNone')}</p>
        ) : (
          <RowList>
            {data.entries.map((entry) => (
              <EntryRow key={`${entry.id}-${version}`} entry={entry} month={month} onChanged={changed} />
            ))}
          </RowList>
        )}
      </Section>

      <Section title={t('plan.tips')} description={t('plan.tipsHint')}>
        <Tips tips={data.suggestions} />
        <TextLink to="/worker/help/savings">
          {t('help.savings')}
        </TextLink>
      </Section>

      <Section title={t('plan.trend')} description={t('plan.trendHint')}>
        <SixMonths months={data.trend} chosen={month} onOpen={onOpen} />
      </Section>
    </div>
  )
}

/** Worker: what came in, what went out and what is left. Private to the worker. */
export function MoneyPlanPage() {
  const { t } = useI18n()
  const [month, setMonth] = useState(currentMonth())
  const open = (next: string) => {
    setMonth(next)
    window.scrollTo({ top: 0 })
  }
  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('plan.title')} subtitle={t('plan.private')} backTo="/worker/help/money" />
      <MonthNav month={month} onChange={setMonth} />
      <Month key={month} month={month} onOpen={open} />
    </div>
  )
}
