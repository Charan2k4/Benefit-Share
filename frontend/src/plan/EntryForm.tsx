import { useState, type FormEvent, type ReactNode } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Choices } from '@/components/ui/Choices'
import { TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import type { TranslationKey } from '@/i18n'
import { categoriesOf, type Category } from '@/plan/categories'
import { api } from '@/services/api'
import type { EntryKind, MoneyEntry } from '@/types/api'
import { newClientReference } from '@/utils/clientRef'
import { currentMonth, parseAmount, todayIso } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

/** Today, or the last day of a month that is over. */
function lastDay(month: string): string {
  if (month === currentMonth()) return todayIso()
  const [year, number] = month.split('-').map(Number)
  return `${month}-${new Date(year, number, 0).getDate()}`
}

interface EntryFormProps {
  kind: EntryKind
  month: string
  /** Given when an entry is changed. */
  entry?: MoneyEntry
  onSaved: () => void
  onCancel: () => void
  children?: ReactNode
}

/** Write down money that was spent, or money that did not come from a household. */
export function EntryForm({ kind, month, entry, onSaved, onCancel, children }: EntryFormProps) {
  const { t } = useI18n()
  const [category, setCategory] = useState<Category | null>(entry?.category ?? null)
  const [amount, setAmount] = useState(entry ? String(Number(entry.amount)) : '')
  const [day, setDay] = useState(entry?.entry_date ?? lastDay(month))
  const [note, setNote] = useState(entry?.note ?? '')
  const [errors, setErrors] = useState<{ category?: string; amount?: string; day?: string }>({})
  const [reference] = useState(newClientReference)
  const { busy, error, run } = useSubmit()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const value = parseAmount(amount)
    const next = {
      category: category ? undefined : t('plan.choose'),
      amount: value ? undefined : t('salary.invalidAmount'),
      day: day ? undefined : t('plan.dayMissing'),
    }
    setErrors(next)
    if (!category || !value || !day) return
    const values = { kind, category, amount: value, entry_date: day, note: blankToNull(note) }
    if (await run(() => (entry ? api.changeMoneyEntry(entry.id, values) : api.addMoneyEntry({ ...values, client_reference: reference })))) onSaved()
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <Choices
        label={t(kind === 'expense' ? 'plan.whatFor' : 'plan.whereFrom')}
        options={categoriesOf(kind).map(({ category: value, icon }) => ({ value, icon, label: t(`${kind}.${value}` as TranslationKey) }))}
        value={category}
        onChange={setCategory}
        error={errors.category}
        twoColumns
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('plan.amount')} inputMode="decimal" autoComplete="off" maxLength={14} value={amount} onChange={(event) => setAmount(event.target.value)} error={errors.amount} />
        <TextField label={t('plan.day')} type="date" max={todayIso()} value={day} onChange={(event) => setDay(event.target.value)} error={errors.day} />
      </div>
      <TextField label={t('plan.note')} optional maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="lg" loading={busy}>
          {t('common.save')}
        </Button>
        <Button variant="secondary" size="lg" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
      {children}
    </form>
  )
}
