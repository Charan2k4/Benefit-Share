/** Small building blocks shared by the employment (M4) and salary (M5) screens. */
import { Bell, CheckCheck } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, SectionHeader } from '@/components/ui/Card'
import { useI18n } from '@/contexts/I18nContext'
import { api } from '@/services/api'
import type {
  AdvanceStatusValue,
  AppNotification,
  ConnectionStatus,
  EmploymentStatus,
  MonthSummary,
  MonthTotals,
  NotificationList,
  WorkerResponse,
} from '@/types/api'
import { cn } from '@/utils/cn'
import { formatDate, formatMoney, formatMonth, isPositive } from '@/utils/money'

// ---------------------------------------------------------------- badges
export function EmploymentBadge({ status }: { status: EmploymentStatus }) {
  const { t } = useI18n()
  return <Badge tone={status === 'active' ? 'success' : 'neutral'}>{t(`employmentStatus.${status}`)}</Badge>
}

export function ConnectionBadge({ status }: { status: ConnectionStatus }) {
  const { t } = useI18n()
  const tone = status === 'approved' ? 'success' : status === 'pending' ? 'warning' : 'neutral'
  return <Badge tone={tone}>{t(`connection.${status}`)}</Badge>
}

export function ResponseBadge({ status }: { status: WorkerResponse }) {
  const { t } = useI18n()
  const tone = status === 'acknowledged' ? 'success' : status === 'disputed' ? 'warning' : 'neutral'
  return <Badge tone={tone}>{t(`response.${status}`)}</Badge>
}

export function AdvanceBadge({ status }: { status: AdvanceStatusValue }) {
  const { t } = useI18n()
  const tone = status === 'recovered' ? 'success' : status === 'waived' ? 'neutral' : 'brand'
  return <Badge tone={tone}>{t(`advanceStatus.${status}`)}</Badge>
}

// ---------------------------------------------------------------- money
export function Amount({ value, className }: { value: string | number | null | undefined; className?: string }) {
  const { language } = useI18n()
  return <span className={cn('tabular-nums', className)}>{formatMoney(value, language)}</span>
}

/**
 * The salary formula, one line per figure:
 *   due = agreed + adjustments;  outstanding = due − paid − advance deducted.
 * Bonuses and advances given are listed below, separately.
 */
export function MoneyBreakdown({ figures, compact = false }: { figures: MonthSummary | MonthTotals; compact?: boolean }) {
  const { t } = useI18n()
  const row = (label: string, value: string, strong = false, sign = '') => (
    <div className={cn('flex items-center justify-between gap-3 py-1.5', strong && 'border-t border-sand-200 pt-2 font-bold')}>
      <dt className={strong ? 'text-ink' : 'text-muted'}>{label}</dt>
      <dd className="tabular-nums">
        {sign}
        <Amount value={value} />
      </dd>
    </div>
  )
  return (
    <dl className={cn('text-sm', !compact && 'sm:text-base')}>
      {row(t('money.agreed'), figures.agreed_salary)}
      {Number(figures.adjustments) !== 0 && row(t('money.adjustments'), figures.adjustments, false, Number(figures.adjustments) > 0 ? '+ ' : '')}
      {row(t('money.due'), figures.due, true)}
      {row(t('money.paid'), figures.payments, false, '− ')}
      {isPositive(figures.advance_deductions) && row(t('money.deducted'), figures.advance_deductions, false, '− ')}
      {row(t('money.outstanding'), figures.outstanding, true)}
      {(isPositive(figures.bonuses) || isPositive(figures.advances_given)) && (
        <div className="mt-2 rounded-lg bg-sand-50 px-3 py-1">
          {isPositive(figures.bonuses) && row(t('money.bonuses'), figures.bonuses)}
          {isPositive(figures.advances_given) && row(t('money.advancesGiven'), figures.advances_given)}
        </div>
      )}
    </dl>
  )
}

/** Three large figures for a month: due, received, outstanding. */
export function MonthTiles({ figures }: { figures: MonthSummary | MonthTotals }) {
  const { t } = useI18n()
  const tiles = [
    { label: t('money.due'), value: figures.due },
    { label: t('money.totalReceived'), value: figures.total_received },
    { label: t('money.outstanding'), value: figures.outstanding, warn: isPositive(figures.outstanding) },
  ]
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {tiles.map((tile) => (
        <div key={tile.label} className={cn('rounded-2xl border bg-white p-4 shadow-sm', tile.warn ? 'border-marigold-100' : 'border-sand-200')}>
          <p className="text-sm font-medium text-muted">{tile.label}</p>
          <p className={cn('mt-1 text-2xl font-bold sm:text-3xl', tile.warn && 'text-marigold-800')}>
            <Amount value={tile.value} />
          </p>
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- month select
export function MonthSelect({ value, months, onChange, label }: { value: string; months: string[]; onChange: (month: string) => void; label?: string }) {
  const { t, language } = useI18n()
  return (
    <label className="inline-flex flex-col gap-1 text-sm font-semibold text-ink">
      {label ?? t('common.month')}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-12 rounded-xl border border-sand-300 bg-white px-4 text-base font-normal focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200"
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

// ---------------------------------------------------------------- notifications
/** Translate a notification: amounts and months in its params are formatted first. */
function useNotificationText() {
  const { tMaybe, t, language } = useI18n()
  return (notification: AppNotification) => {
    const vars: Record<string, string> = {}
    for (const [key, value] of Object.entries(notification.params)) {
      if (value === null || value === undefined) continue
      if (key === 'amount') vars[key] = formatMoney(String(value), language)
      else if (key === 'month') vars[key] = formatMonth(String(value), language)
      else vars[key] = String(value)
    }
    return tMaybe(`notifications.${notification.code}`, t('notifications.generic'), vars)
  }
}

export function NotificationsCard({ initial }: { initial: NotificationList }) {
  const { t, language } = useI18n()
  const text = useNotificationText()
  const [list, setList] = useState(initial)
  const [busy, setBusy] = useState(false)

  const markRead = async (id: string) => {
    await api.markNotificationRead(id).catch(() => undefined)
    setList((current) => ({
      unread: Math.max(current.unread - 1, 0),
      items: current.items.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n)),
    }))
  }

  const markAll = async () => {
    setBusy(true)
    try {
      await api.markAllNotificationsRead()
      setList((current) => ({ unread: 0, items: current.items.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })) }))
    } catch {
      // Keep the list as it is; the user can try again.
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <SectionHeader
        title={t('notifications.title')}
        icon={<Bell className="size-5" aria-hidden />}
        description={list.unread > 0 ? t('notifications.unread', { count: list.unread }) : undefined}
        action={
          list.unread > 0 ? (
            <Button variant="ghost" onClick={() => void markAll()} loading={busy} icon={<CheckCheck className="size-4" aria-hidden />}>
              {t('notifications.markAll')}
            </Button>
          ) : undefined
        }
      />
      {list.items.length === 0 ? (
        <p className="text-muted">{t('notifications.none')}</p>
      ) : (
        <ul className="divide-y divide-sand-200">
          {list.items.map((notification) => {
            const unread = !notification.read_at
            const body = <span className={cn(unread ? 'font-semibold text-ink' : 'text-muted')}>{text(notification)}</span>
            return (
              <li key={notification.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  {notification.link ? (
                    <Link to={notification.link} onClick={() => unread && void markRead(notification.id)} className="hover:underline">
                      {body}
                    </Link>
                  ) : (
                    body
                  )}
                  <p className="text-xs text-muted">{formatDate(notification.created_at, language)}</p>
                </div>
                {unread && (
                  <button
                    type="button"
                    onClick={() => void markRead(notification.id)}
                    className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                  >
                    {t('notifications.markRead')}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

// ---------------------------------------------------------------- confirm checkbox
export function ConfirmCheckbox({ checked, onChange, label, error }: { checked: boolean; onChange: (value: boolean) => void; label: string; error?: string | null }) {
  return (
    <div className="space-y-1">
      <label className="flex items-start gap-3 rounded-xl border border-sand-300 bg-sand-50 p-3 text-sm font-medium">
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 size-5 accent-brand-700" />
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
