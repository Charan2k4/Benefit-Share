import type { ReactNode } from 'react'
import { useI18n } from '@/contexts/I18nContext'

interface EmptyStateProps {
  icon: ReactNode
  title: string
  description: string
  /** Marks content that arrives with a later milestone. */
  comingSoon?: boolean
  action?: ReactNode
}

export function EmptyState({ icon, title, description, comingSoon, action }: EmptyStateProps) {
  const { t } = useI18n()
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-sand-300 bg-sand-50 px-5 py-8 text-center">
      <span className="mb-3 rounded-full bg-white p-3 text-brand-600 shadow-sm">{icon}</span>
      <p className="font-semibold text-ink">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>
      {comingSoon && (
        <span className="mt-3 rounded-full bg-marigold-100 px-3 py-1 text-xs font-semibold text-marigold-800">
          {t('common.comingSoon')}
        </span>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
