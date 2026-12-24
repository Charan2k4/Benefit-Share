import { useI18n } from '@/contexts/I18nContext'
import { plainNumber, slotText } from '@/employment/schedule'
import type { WorkSchedule } from '@/types/api'

/**
 * "Mon – Sat, 8:00 am – 11:00 am". Older employments have only a sentence that
 * the employer typed; it is shown until real times are added.
 */
export function ScheduleText({ schedule, text }: { schedule: WorkSchedule | null; text: string | null }) {
  const { t, language } = useI18n()
  if (!schedule) return <>{text ?? t('employment.notSet')}</>
  return (
    <>
      {schedule.slots.map((slot) => {
        const line = slotText(slot, language, t('schedule.everyDay'))
        return (
          <span key={line} className="block">
            {line}
          </span>
        )
      })}
      <span className="block text-sm font-normal text-muted">{t('schedule.hoursPerWeek', { hours: plainNumber(schedule.hours_per_week) })}</span>
    </>
  )
}
