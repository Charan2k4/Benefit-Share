import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '@/utils/cn'

export function Card({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('rounded-2xl border border-sand-200 bg-white p-5 shadow-sm sm:p-6', className)} {...rest} />
}

interface SectionHeaderProps {
  title: string
  description?: string
  icon?: ReactNode
  action?: ReactNode
  as?: 'h2' | 'h3'
}

export function SectionHeader({ title, description, icon, action, as: Heading = 'h2' }: SectionHeaderProps) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        {icon && <span className="mt-0.5 rounded-lg bg-brand-50 p-2 text-brand-700">{icon}</span>}
        <div>
          <Heading className="text-lg font-bold text-ink">{title}</Heading>
          {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
        </div>
      </div>
      {action}
    </div>
  )
}
