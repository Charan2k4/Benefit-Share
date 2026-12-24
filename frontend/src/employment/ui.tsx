/** Small building blocks shared by the employment (M4) and salary (M5) screens. */
import type { ReactNode } from 'react'
import { StatusText, type StatusTone } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import type { AdvanceStatusValue, ConnectionStatus, EmploymentStatus, MonthSummary, MonthTotals, WorkerResponse } from '@/types/api'
import { cn } from '@/utils/cn'
import { currentMonth, formatMoney, formatMonth, isPositive } from '@/utils/money'

/** Who is reading: the same record is described differently to each side. */
export type Viewer = 'worker' | 'employer'

// ---------------------------------------------------------------- status sentences
export function EmploymentStatusText({ status, viewer }: { status: EmploymentStatus; viewer: Viewer }) {
  const { t } = useI18n()
  return <StatusText tone={status === 'active' ? 'success' : 'neutral'}>{t(`employmentStatus.${viewer}.${status}`)}</StatusText>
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
 * "You will get ₹5,000 more this month." and one short line below it.
 */
export function MoneyMessage({ figures, month, viewer, as: Heading = 'p' }: { figures: Figures; month: string; viewer: Viewer; as?: 'p' | 'h1' | 'h2' }) {
  const { t, language } = useI18n()
  const key = month.slice(0, 7)
  const vars = { month: formatMonth(key, language), amount: formatMoney(figures.outstanding, language) }
  const isCurrent = key === currentMonth()

  let message: string
  if (isPositive(figures.outstanding)) message = isCurrent ? t(`money.${viewer}.moreThisMonth`, vars) : t(`money.${viewer}.moreForMonth`, vars)
  else if (isPositive(figures.due)) message = t(`money.${viewer}.complete`, vars)
  else message = t(`money.${viewer}.nothing`, vars)

  const received = isPositive(figures.total_received)
  return (
    <div>
      <Heading className="text-2xl font-bold leading-snug text-ink">{message}</Heading>
      {(received || isPositive(figures.due)) && (
        <p className="mt-1 text-muted">
          {received ? t(`money.${viewer}.soFar`, { amount: formatMoney(figures.total_received, language) }) : t(`money.${viewer}.noneYet`)}
        </p>
      )}
    </div>
  )
}

/**
 * The salary sum, one line per figure:
 *   due = agreed + changes + extra hours;  still to pay = due − paid − advance taken back.
 * Bonuses and advances given are listed below, separately.
 */
export function MoneyBreakdown({ figures }: { figures: Figures }) {
  const { t } = useI18n()
  const row = (label: string, value: string, strong = false, sign = '') => (
    <div className={cn('flex items-center justify-between gap-3 py-2', strong && 'border-t border-sand-200 font-bold')}>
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
        className="min-h-14 rounded-xl border border-sand-300 bg-white px-4 text-base font-normal focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200"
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
      <label className="flex min-h-14 items-center gap-3 rounded-xl border border-sand-300 bg-sand-50 p-3 font-medium">
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-6 shrink-0 accent-brand-700" />
        <span>{label}</span>
      </label>
      {error && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}
