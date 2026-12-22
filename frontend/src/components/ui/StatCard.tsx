import type { ReactNode } from 'react'
import { useI18n } from '@/contexts/I18nContext'

interface StatCardProps {
  label: string
  value: ReactNode
  icon: ReactNode
  hint?: string
  comingSoon?: boolean
}

export function StatCard({ label, value, icon, hint, comingSoon }: StatCardProps) {
  const { t } = useI18n()
  return (
    <div className="rounded-2xl border border-sand-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-muted">{label}</p>
        <span className="text-brand-600">{icon}</span>
      </div>
      <p className="mt-2 text-3xl font-bold tabular-nums text-ink">{comingSoon ? '—' : value}</p>
      {(hint || comingSoon) && <p className="mt-1 text-xs text-muted">{comingSoon ? t('common.comingSoon') : hint}</p>}
    </div>
  )
}
