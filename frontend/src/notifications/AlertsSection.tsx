import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { RowList, Section } from '@/components/ui/Section'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { useMessageText } from '@/notifications/text'
import { api } from '@/services/api'
import type { DashboardAlert, NotificationList } from '@/types/api'
import { cn } from '@/utils/cn'
import { formatDateTime } from '@/utils/money'

const EDGE: Record<DashboardAlert['level'], string> = {
  warning: 'border-l-terracotta-500',
  info: 'border-l-brand-500',
  success: 'border-l-brand-600',
}

export function AlertRow({ level, link, children }: { level: DashboardAlert['level']; link: string | null; children: ReactNode }) {
  const box = cn('flex min-h-14 items-center justify-between gap-3 rounded-lg border border-l-8 border-sand-200 bg-white px-4 py-3 font-medium', EDGE[level])
  if (!link) return <p className={box}>{children}</p>
  return (
    <Link to={link} className={cn(box, 'hover:bg-sand-50')}>
      <span>{children}</span>
      <ChevronRight className="size-6 shrink-0 text-muted" aria-hidden />
    </Link>
  )
}

/**
 * What needs an answer. Each line is one sentence, and tapping it opens the
 * right page. `children`: lines the page works out itself, shown first.
 */
export function AlertsSection({ title, alerts, children }: { title: string; alerts: DashboardAlert[]; children?: ReactNode }) {
  const { t } = useI18n()
  const text = useMessageText()
  return (
    <Section title={title}>
      {alerts.length === 0 && !children ? (
        <p className="text-muted">{t('home.noAlerts')}</p>
      ) : (
        <ul className="space-y-2">
          {children}
          {alerts.map((alert, index) => (
            // Several alerts can have the same code and link, so the position is part of the key.
            <li key={`${alert.code}-${index}`}>
              <AlertRow level={alert.level} link={alert.link}>
                {text('alerts', alert.code, alert.params, alert.code)}
              </AlertRow>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

/** The newest messages, read or not. Everything older is on the page of messages. */
export function RecentMessages({ notifications, allPath }: { notifications: NotificationList; allPath: string }) {
  const { t, language } = useI18n()
  const text = useMessageText()
  const newest = notifications.items.slice(0, 3)
  if (newest.length === 0) return null
  return (
    <Section title={t('home.recent')}>
      <RowList>
        {newest.map((message) => {
          const unread = !message.read_at
          const body = (
            <>
              <span className={cn('block', unread && 'font-semibold')}>
                {unread && <span className="sr-only">{t('notifications.new')} </span>}
                {text('notifications', message.code, message.params, t('notifications.generic'))}
              </span>
              <span className="block text-sm text-muted">{formatDateTime(message.created_at, language)}</span>
            </>
          )
          return (
            <li key={message.id} className={cn('py-3', unread && 'border-l-4 border-l-brand-600 pl-3')}>
              {message.link ? (
                <Link to={message.link} onClick={() => unread && void api.markNotificationRead(message.id).catch(() => undefined)} className="block hover:underline">
                  {body}
                </Link>
              ) : (
                body
              )}
            </li>
          )
        })}
      </RowList>
      <TextLink to={allPath}>{t('home.allMessages')}</TextLink>
    </Section>
  )
}
