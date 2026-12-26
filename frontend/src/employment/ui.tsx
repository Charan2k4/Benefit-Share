/** Small building blocks shared by the employment (M4) and salary (M5) screens. */
import type { ReactNode } from 'react'
import { StatusText, type StatusTone } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { stillOpen, type Viewer } from '@/employment/job'
import type { AdvanceStatusValue, Agreement, ConnectionStatus, MonthSummary, MonthTotals, WorkerResponse, WorkHistoryEntry } from '@/types/api'
import { cn } from '@/utils/cn'
import { currentMonth, formatMoney, formatMonth, isPositive } from '@/utils/money'

/**
 * "Entered by the employer · Waiting for confirmation". Something that only
 * one side entered is never shown as confirmed.
 */
export function AgreementText({ record, viewer }: { record: Pick<Agreement, 'entered_by' | 'waiting_for'> & { state: WorkHistoryEntry['state'] }; viewer: Viewer }) {
  const { t } = useI18n()
  if (record.state === 'confirmed') return <StatusText tone="success">{t('agreement.confirmed')}</StatusText>
  const state = record.state === 'waiting' && record.waiting_for === viewer ? 'waitingForYou' : record.state
  return (
    <StatusText tone={record.state === 'own' ? 'neutral' : 'warning'}>
      {t(`agreement.entered.${record.entered_by}`)} · {t(`agreement.${state}`)}
    </StatusText>
  )
}

export function ConnectionStatusText({ status, viewer }: { status: ConnectionStatus; viewer: Viewer }) {
  const { t } = useI18n()
  const tone: StatusTone = status === 'approved' ? 'success' : status === 'pending' ? 'warning' : 'neutral'
  return <StatusText tone={tone}>{t(`connection.${viewer}.${status}`)}</StatusText>
}

export function ResponseStatusText({ status, viewer }: { status: WorkerResponse; viewer: Viewer }) {
  const { t } = useI18n()
  const tone: StatusTone = status === 'acknowledged' ? 'success' : status === 'disputed' ? 'warning' : 'neutral'
  return <StatusText tone={tone}>{t(`response.${viewer}.${status}`)}</StatusText>
}

export function AdvanceStatusText({ status }: { status: AdvanceStatusValue }) {
  const { t } = useI18n()
  return <StatusText tone={status === 'recovered' ? 'success' : 'neutral'}>{t(`advanceStatus.${status}`)}</StatusText>
}

// ---------------------------------------------------------------- money
export function Amount({ value, className }: { value: string | number | null | undefined; className?: string }) {
  const { language } = useI18n()
  return <span className={cn('tabular-nums', className)}>{formatMoney(value, language)}</span>
}

type Figures = MonthSummary | MonthTotals


/**
 * The one thing people want to know about a month, as a sentence:
 * "You will get ₹5,000 more this month." and one or two short lines below it.
 */
export function MoneyMessage({ figures, month, viewer, as: Heading = 'p' }: { figures: Figures; month: string; viewer: Viewer; as?: 'p' | 'h1' | 'h2' }) {
  const { t, language } = useI18n()
  const key = month.slice(0, 7)
  const open = stillOpen(figures, viewer)
  const vars = { month: formatMonth(key, language), amount: formatMoney(open, language) }
  const isCurrent = key === currentMonth()

  let message: string
  if (isPositive(open)) message = isCurrent ? t(`money.${viewer}.moreThisMonth`, vars) : t(`money.${viewer}.moreForMonth`, vars)
  else if (isPositive(figures.due)) message = t(`money.${viewer}.complete`, vars)
  else message = t(`money.${viewer}.nothing`, vars)

  const settled = viewer === 'worker' ? figures.confirmed : figures.payments
  return (
    <div>
      <Heading className="text-2xl font-semibold leading-snug">{message}</Heading>
      {(isPositive(settled) || isPositive(figures.due)) && (
        <p className="mt-1 text-muted">{isPositive(settled) ? t(`money.${viewer}.soFar`, { amount: formatMoney(settled, language) }) : t(`money.${viewer}.noneYet`)}</p>
      )}
      {isPositive(figures.waiting) && <p className="mt-1 font-medium text-terracotta-800">{t(`money.${viewer}.waiting`, { amount: formatMoney(figures.waiting, language) })}</p>}
    </div>
  )
}

/**
 * The salary sum, one line per figure:
 *   due = agreed + changes + extra hours;  still to pay = due − paid − advance taken back.
 * Payments the worker has not confirmed yet are shown on their own line.
 * Bonuses and advances given are listed below, separately.
 */
export function MoneyBreakdown({ figures }: { figures: Figures }) {
  const { t } = useI18n()
  const row = (label: string, value: string, strong = false, sign = '') => (
    <div className={cn('flex items-center justify-between gap-3 py-2', strong && 'border-t border-sand-200 font-semibold')}>
      <dt className={strong ? 'text-ink' : 'text-muted'}>{label}</dt>
      <dd className="whitespace-nowrap tabular-nums">
        {sign}
        <Amount value={value} />
      </dd>
    </div>
  )
  return (
    <dl>
      {row(t('money.agreed'), figures.agreed_salary)}
      {Number(figures.adjustments) !== 0 && row(t('money.adjustments'), figures.adjustments, false, Number(figures.adjustments) > 0 ? '+ ' : '')}
      {isPositive(figures.overtime) && row(t('money.overtime'), figures.overtime, false, '+ ')}
      {row(t('money.due'), figures.due, true)}
      {row(t('money.paid'), figures.payments, false, '− ')}
      {isPositive(figures.advance_deductions) && row(t('money.deducted'), figures.advance_deductions, false, '− ')}
      {row(t('money.outstanding'), figures.outstanding, true)}
      {isPositive(figures.waiting) && row(t('money.notConfirmed'), figures.waiting)}
      {isPositive(figures.bonuses) && row(t('money.bonuses'), figures.bonuses)}
      {isPositive(figures.advances_given) && row(t('money.advancesGiven'), figures.advances_given)}
    </dl>
  )
}

// ---------------------------------------------------------------- month select
export function MonthSelect({ value, months, onChange, label }: { value: string; months: string[]; onChange: (month: string) => void; label?: string }) {
  const { t, language } = useI18n()
  return (
    <label className="flex w-full max-w-xs flex-col gap-1.5 font-semibold text-ink">
      {label ?? t('common.month')}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-14 rounded-lg border border-edge bg-white px-4 text-base font-normal focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200"
      >
        {months.map((month) => (
          <option key={month} value={month}>
            {formatMonth(month, language)}
          </option>
        ))}
      </select>
    </label>
  )
}

// ---------------------------------------------------------------- definition list
export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="font-medium text-ink">{children}</dd>
    </div>
  )
}

// ---------------------------------------------------------------- confirm checkbox
export function ConfirmCheckbox({ checked, onChange, label, error }: { checked: boolean; onChange: (value: boolean) => void; label: string; error?: string | null }) {
  return (
    <div className="space-y-1">
      <label className="flex min-h-14 items-center gap-3 rounded-lg border border-sand-300 bg-sand-50 p-3 font-medium">
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-6 shrink-0 accent-brand-700" />
        <span>{label}</span>
      </label>
      {error && (
        <p role="alert" className="text-sm font-medium text-danger-700">
          {error}
        </p>
      )}
    </div>
  )
}
