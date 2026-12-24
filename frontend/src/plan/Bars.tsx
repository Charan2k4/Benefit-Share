/** Horizontal bars with the amount written at the end, so nobody has to estimate a length. */
import { useI18n } from '@/contexts/I18nContext'
import type { TrendMonth } from '@/types/api'
import { cn } from '@/utils/cn'
import { formatMoney, localeFor, parseDate } from '@/utils/money'

const COLOR = { in: 'bg-money-in', out: 'bg-money-out' }

/** The bar uses the width that is left after the amount. */
export function Bar({ amount, largest, tone, strong }: { amount: string; largest: number; tone: keyof typeof COLOR; strong?: boolean }) {
  const { language } = useI18n()
  const share = largest > 0 ? Math.max(Number(amount), 0) / largest : 0
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden className={cn('h-3 shrink-0 rounded-r', COLOR[tone])} style={{ width: `calc((100% - 6.5rem) * ${share.toFixed(4)})` }} />
      <span className={cn('whitespace-nowrap text-sm text-ink', strong && 'font-bold')}>{formatMoney(amount, language)}</span>
    </span>
  )
}

function Key({ tone, label }: { tone: keyof typeof COLOR; label: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className={cn('size-4 rounded', COLOR[tone])} />
      {label}
    </span>
  )
}

/** Money in and money out, month by month. Every month opens when it is tapped. */
export function SixMonths({ months, chosen, onOpen }: { months: TrendMonth[]; chosen: string; onOpen: (month: string) => void }) {
  const { t, language } = useI18n()
  const largest = Math.max(...months.flatMap((month) => [Number(month.income), Number(month.expenses)]))
  const name = new Intl.DateTimeFormat(localeFor(language), { month: 'short' })
  return (
    <div className="rounded-2xl border border-sand-200 bg-white p-4 shadow-sm">
      <p className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-sm font-medium">
        <Key tone="in" label={t('plan.in')} />
        <Key tone="out" label={t('plan.out')} />
      </p>
      <ul className="divide-y divide-sand-200">
        {months.map(({ month, income, expenses }) => (
          <li key={month}>
            <button
              type="button"
              onClick={() => onOpen(month)}
              aria-current={month === chosen ? 'true' : undefined}
              className="grid w-full grid-cols-[4rem_1fr] items-center gap-2 rounded-xl py-2 text-left hover:bg-sand-50"
            >
              <span className={cn('text-sm', month === chosen ? 'font-bold' : 'text-muted')}>{name.format(parseDate(month))}</span>
              <span className="min-w-0">
                <span className="sr-only">{t('plan.in')}: </span>
                <Bar amount={income} largest={largest} tone="in" strong={month === chosen} />
                <span className="sr-only">{t('plan.out')}: </span>
                <Bar amount={expenses} largest={largest} tone="out" strong={month === chosen} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
