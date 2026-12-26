import type { ReactNode } from 'react'

interface EmptyStateProps {
  title: string
  description?: string
  action?: ReactNode
}

/** What to say when a list is empty: what it means, and the next step. */
export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="border-y border-sand-300 py-6">
      <p className="font-semibold text-brand-700">{title}</p>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
