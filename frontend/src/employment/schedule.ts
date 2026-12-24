/** Agreed working days and times: how they are written, shown and checked. */
import type { TranslationKey } from '@/i18n'
import type { WorkSlot } from '@/types/api'
import { formatTime, localeFor } from '@/utils/money'

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const // Monday to Sunday

/** One visit while it is being typed. */
export interface SlotDraft {
  weekdays: number[]
  start: string
  end: string
}

export const newSlot = (): SlotDraft => ({ weekdays: [1, 2, 3, 4, 5, 6], start: '', end: '' })

export const toDrafts = (slots: WorkSlot[]): SlotDraft[] => slots.map((slot) => ({ weekdays: slot.weekdays, start: slot.start_time, end: slot.end_time }))

export function weekdayName(day: number, language: string, width: 'short' | 'long' = 'short'): string {
  // 1 January 2024 was a Monday.
  return new Intl.DateTimeFormat(localeFor(language), { weekday: width }).format(new Date(2024, 0, day))
}

/** [1,2,3,4,5,6] -> "Mon – Sat"; [1,3,5] -> "Mon, Wed, Fri". */
export function daysText(weekdays: number[], language: string, everyDay: string): string {
  if (weekdays.length === 7) return everyDay
  const days = [...weekdays].sort((a, b) => a - b)
  const [first, last] = [days[0], days[days.length - 1]]
  const inARow = days.length > 2 && last - first === days.length - 1
  if (inARow) return `${weekdayName(first, language)} – ${weekdayName(last, language)}`
  return days.map((day) => weekdayName(day, language)).join(', ')
}

export function slotText(slot: WorkSlot, language: string, everyDay: string): string {
  return `${daysText(slot.weekdays, language, everyDay)}, ${formatTime(slot.start_time, language)} – ${formatTime(slot.end_time, language)}`
}

type Reading = { slots: WorkSlot[] } | { error: TranslationKey } | null

/** What was typed, for the API. Null: no time was entered at all. */
export function readSlots(drafts: SlotDraft[]): Reading {
  if (drafts.every((draft) => !draft.start && !draft.end)) return null
  if (drafts.some((draft) => !draft.start || !draft.end || draft.weekdays.length === 0)) return { error: 'schedule.missing' }
  if (drafts.some((draft) => draft.start === draft.end)) return { error: 'schedule.sameTime' }
  return { slots: drafts.map((draft) => ({ weekdays: [...draft.weekdays].sort((a, b) => a - b), start_time: draft.start, end_time: draft.end })) }
}

/** "78.00" -> "78", "19.50" -> "19.5" */
export const plainNumber = (value: string | number) => String(Number(value))
