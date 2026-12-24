import { useId, type HTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/utils/cn'

export function Card({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('rounded-2xl border border-sand-200 bg-white p-5 shadow-sm sm:p-6', className)} {...rest} />
}

interface SectionHeaderProps {
  title: string
  description?: string
  action?: ReactNode
  as?: 'h2' | 'h3'
}

/** Heading inside a card: plain text, no decoration. */
export function SectionHeader({ title, description, action, as: Heading = 'h2' }: SectionHeaderProps) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <Heading className="text-xl font-bold text-ink">{title}</Heading>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {action}
    </div>
  )
}

interface SectionProps {
  title: string
  description?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}

/** A part of a page without a box around it. Prefer this to nesting cards. */
export function Section({ title, description, action, children, className }: SectionProps) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={cn('space-y-3', className)}>
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <div>
          <h2 id={id} className="text-xl font-bold text-ink">
            {title}
          </h2>
          {description && <p className="text-sm text-muted">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Rows separated by thin lines in one white panel. */
export function RowList({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={cn('divide-y divide-sand-200 rounded-2xl border border-sand-200 bg-white px-4 shadow-sm sm:px-5', className)}>{children}</ul>
}
