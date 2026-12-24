import { useMemo } from 'react'
import { useI18n } from '@/contexts/I18nContext'
import type { Attendance, AttendanceChange, Visit } from '@/types/api'
import { formatTime } from '@/utils/money'

/**
 * Moments of work arrive in the household's own time, for example
 * "2026-12-24T08:02:00+05:30". The clock part is shown as it is, so both sides
 * see the same time even if a phone is set to another time zone.
 */
export const clockOf = (moment: string) => moment.slice(11, 16)
export const dayOf = (moment: string) => moment.slice(0, 10)

/** Times and durations as words, in the user's language. */
export function useWorkText() {
  const { t, language } = useI18n()
  return useMemo(() => {
    const clock = (moment: string) => formatTime(clockOf(moment), language)
    return {
      clock,
      /** "8:00 am – 11:00 am, 5:00 pm – 6:00 pm" */
      visits: (visits: Visit[]) => visits.map((v) => `${formatTime(v.start_time, language)} – ${formatTime(v.end_time, language)}`).join(', '),
      /** "8:02 am – 11:00 am", or "8:02 am – still working" */
      times: (record: Attendance | AttendanceChange) =>
        record.check_out_at ? `${clock(record.check_in_at)} – ${clock(record.check_out_at)}` : t('record.stillWorking', { time: clock(record.check_in_at) }),
      /** 215 -> "3 h 35 min" */
      duration: (minutes: number) => {
        const hours = Math.floor(minutes / 60)
        const rest = minutes % 60
        if (hours === 0) return t('duration.minutes', { minutes: rest })
        return rest === 0 ? t('duration.hours', { hours }) : t('duration.hoursMinutes', { hours, minutes: rest })
      },
    }
  }, [t, language])
}

/** Work that is finished and still needs the household's answer. */
export const isWaiting = (record: Attendance) => record.status === 'pending' && record.check_out_at !== null

/** Days in the past that can still be added or asked for. The server checks the same. */
export const DAYS_BACK = 31

export function daysAgo(day: string, count: number): string {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, date - count)).toISOString().slice(0, 10)
}
