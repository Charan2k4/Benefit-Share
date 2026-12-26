import { Bell } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useI18n } from '@/contexts/I18nContext'
import { api } from '@/services/api'

/** Link to the messages page, with the number of new messages. */
export function NotificationBell({ to }: { to: string }) {
  const { t } = useI18n()
  const { pathname } = useLocation()
  const [unread, setUnread] = useState(0)

  // Refreshed on every page change, so the number follows what was just read.
  useEffect(() => {
    let active = true
    api
      .unreadCount()
      .then((result) => active && setUnread(result.unread))
      .catch(() => undefined) // The number is a hint; the page itself reports errors.
    return () => {
      active = false
    }
  }, [pathname])

  const label = unread > 0 ? t('notifications.bellUnread', { count: unread }) : t('notifications.title')
  return (
    <Link to={to} aria-label={label} className="relative flex size-12 items-center justify-center rounded-lg text-ink hover:bg-sand-100">
      <Bell className="size-6" aria-hidden />
      {unread > 0 && (
        <span className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger-700 px-1 text-xs font-semibold text-white" aria-hidden>
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </Link>
  )
}
