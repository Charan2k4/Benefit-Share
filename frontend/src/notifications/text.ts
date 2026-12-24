import { useI18n } from '@/contexts/I18nContext'
import type { MessageParams } from '@/types/api'
import { formatDate, formatDays, formatMoney, formatMonth, formatTime } from '@/utils/money'

/**
 * Turns a message code from the server into a sentence in the user's language.
 * Values are formatted by the ending of their name: amount, month, date, time,
 * days ("2026-12-05/2026-12-07", the first and the last day).
 */
export function useMessageText() {
  const { tMaybe, language } = useI18n()
  return (prefix: 'notifications' | 'alerts' | 'tip', code: string, params: MessageParams, fallback: string) => {
    const vars: Record<string, string> = {}
    for (const [key, value] of Object.entries(params)) {
      if (value === null || value === undefined) continue
      const text = String(value)
      if (key.endsWith('amount')) vars[key] = formatMoney(text, language)
      else if (key.endsWith('month')) vars[key] = formatMonth(text, language)
      else if (key.endsWith('date')) vars[key] = formatDate(text, language)
      else if (key.endsWith('time')) vars[key] = formatTime(text, language)
      else if (key.endsWith('days')) {
        const [first, last = first] = text.split('/')
        vars[key] = formatDays(first, last, language)
      }
      else vars[key] = text
    }
    return tMaybe(`${prefix}.${code}`, fallback, vars)
  }
}
