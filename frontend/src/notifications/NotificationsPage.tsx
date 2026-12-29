import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { RowList } from '@/components/ui/Section'
import { EmptyState } from '@/components/ui/EmptyState'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { useMessageText } from '@/notifications/text'
import { api } from '@/services/api'
import { cn } from '@/utils/cn'
import { formatDateTime } from '@/utils/money'

const PAGE = 20

/** Every message the user has received, newest first. */
export function NotificationsPage() {
  const { t, language } = useI18n()
  const text = useMessageText()
  const { data, error, loading, reload, setData } = useAsync(() => api.notifications(PAGE))
  const [reachedEnd, setReachedEnd] = useState(false)
  const { busy, error: actionError, run } = useSubmit()

  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />

  const now = () => new Date().toISOString()
  const markRead = (id: string) => {
    void api.markNotificationRead(id).catch(() => undefined)
    setData({ unread: Math.max(data.unread - 1, 0), items: data.items.map((n) => (n.id === id ? { ...n, read_at: n.read_at ?? now() } : n)) })
  }
  const markAll = async () => {
    if ((await run(async () => (await api.markAllNotificationsRead(), true))) === undefined) return
    setData({ unread: 0, items: data.items.map((n) => ({ ...n, read_at: n.read_at ?? now() })) })
  }
  const loadMore = async () => {
    const older = await run(() => api.notifications(PAGE, data.items.length))
    if (!older) return
    setReachedEnd(older.items.length < PAGE)
    setData({ unread: older.unread, items: [...data.items, ...older.items] })
  }

  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('notifications.title')} subtitle={t('notifications.hint')} />
      {actionError && <Alert tone="error">{actionError}</Alert>}
      {data.unread > 0 && (
        <Button variant="secondary" onClick={() => void markAll()} loading={busy}>
          {t('notifications.markAll')}
        </Button>
      )}
      {data.items.length === 0 ? (
        <EmptyState title={t('notifications.none')} description={t('notifications.noneHint')} />
      ) : (
        <RowList>
          {data.items.map((notification) => {
            const unread = !notification.read_at
            const body = (
              <>
                <span className={cn('block', unread ? 'font-semibold text-ink' : 'text-muted')}>
                  {unread && <span className="sr-only">{t('notifications.new')} </span>}
                  {text('notifications', notification.code, notification.params, t('notifications.generic'))}
                </span>
                <span className="block text-sm text-muted">{formatDateTime(notification.created_at, language)}</span>
              </>
            )
            return (
              <li key={notification.id} className={cn('py-3', unread && 'border-l-4 border-l-brand-600 pl-3')}>
                {notification.link ? (
                  <Link to={notification.link} onClick={() => unread && markRead(notification.id)} className="block hover:underline">
                    {body}
                  </Link>
                ) : (
                  <button type="button" onClick={() => unread && markRead(notification.id)} className="block w-full text-left">
                    {body}
                  </button>
                )}
              </li>
            )
          })}
        </RowList>
      )}
      {!reachedEnd && data.items.length >= PAGE && (
        <Button variant="secondary" onClick={() => void loadMore()} loading={busy}>
          {t('notifications.older')}
        </Button>
      )}
    </div>
  )
}
