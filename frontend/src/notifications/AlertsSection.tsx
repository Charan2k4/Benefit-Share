import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Section } from '@/components/ui/Card'
import { useI18n } from '@/contexts/I18nContext'
import { useMessageText } from '@/notifications/text'
import { api } from '@/services/api'
import type { DashboardAlert, NotificationList } from '@/types/api'
import { cn } from '@/utils/cn'

const EDGE: Record<DashboardAlert['level'], string> = {
  warning: 'border-l-marigold-500',
  info: 'border-l-brand-500',
  success: 'border-l-emerald-600',
}

function AlertRow({ level, link, onOpen, children }: { level: DashboardAlert['level']; link: string | null; onOpen?: () => void; children: ReactNode }) {
  const box = cn('flex min-h-14 items-center justify-between gap-3 rounded-xl border border-l-8 border-sand-200 bg-white px-4 py-3 font-medium shadow-sm', EDGE[level])
  if (!link) return <p className={box}>{children}</p>
  return (
    <Link to={link} onClick={onOpen} className={cn(box, 'hover:bg-sand-50')}>
      <span>{children}</span>
      <ChevronRight className="size-6 shrink-0 text-muted" aria-hidden />
    </Link>
  )
}

/**
 * First thing on every Home page: what needs an answer, then what is new.
 * Each line is one sentence, and tapping it opens the right page.
 */
export function AlertsSection({ alerts, notifications, allPath }: { alerts: DashboardAlert[]; notifications: NotificationList; allPath: string }) {
  const { t } = useI18n()
  const text = useMessageText()
  const unread = notifications.items.filter((n) => !n.read_at).slice(0, 3)

  return (
    <Section
      title={t('home.alerts')}
      action={
        <Link to={allPath} className="font-semibold text-brand-700 underline-offset-4 hover:underline">
          {t('home.allMessages')}
        </Link>
      }
    >
      {alerts.length === 0 && unread.length === 0 ? (
        <p className="text-muted">{t('home.noAlerts')}</p>
      ) : (
        <ul className="space-y-2">
          {alerts.map((alert, index) => (
            // Several alerts can have the same code and link, so the position is part of the key.
            <li key={`${alert.code}-${index}`}>
              <AlertRow level={alert.level} link={alert.link}>
                {text('alerts', alert.code, alert.params, alert.code)}
              </AlertRow>
            </li>
          ))}
          {unread.map((notification) => (
            <li key={notification.id}>
              <AlertRow level="info" link={notification.link} onOpen={() => void api.markNotificationRead(notification.id).catch(() => undefined)}>
                {text('notifications', notification.code, notification.params, t('notifications.generic'))}
              </AlertRow>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
