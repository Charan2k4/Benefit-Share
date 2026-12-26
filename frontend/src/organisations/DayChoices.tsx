import { ManyChoices } from '@/components/ui/Choices'
import { useI18n } from '@/contexts/I18nContext'
import { WEEKDAYS, weekdayName } from '@/employment/schedule'

const DAYS = WEEKDAYS.map(String)

/** On which days somebody works. 1 = Monday … 7 = Sunday. */
export function DayChoices({ value, onChange, optional }: { value: number[]; onChange: (days: number[]) => void; optional?: boolean }) {
  const { t, language } = useI18n()
  return (
    <ManyChoices
      label={t('schedule.days')}
      hint={t('agency.daysHint')}
      optional={optional}
      twoColumns
      options={DAYS.map((day) => ({ value: day, label: weekdayName(Number(day), language, 'long') }))}
      value={value.map(String)}
      onChange={(days) => onChange(days.map(Number))}
    />
  )
}
