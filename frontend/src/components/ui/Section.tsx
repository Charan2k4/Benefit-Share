import { useId, type HTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/utils/cn'

/** A part of a page: a thin line above it and space, no box. */
export function Block({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('border-t border-sand-300 pt-5', className)} {...rest} />
}

/** A box. Only for amounts of money and for the one thing on a page that matters most. */
export function Panel({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return <div className={cn('rounded-lg border border-sand-300 bg-white p-5', className)} {...rest} />
}

interface SectionHeaderProps {
  title: string
  description?: string
  action?: ReactNode
  as?: 'h2' | 'h3'
}

/** Heading inside a block: plain text, no decoration. */
export function SectionHeader({ title, description, action, as: Heading = 'h2' }: SectionHeaderProps) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <Heading className="text-xl font-semibold">{title}</Heading>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {action}
    </div>
  )
}

interface SectionProps {
  title: string
  /** Target of a link within the page. */
  id?: string
  description?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}

/** A titled part of a page. */
export function Section({ title, id: anchor, description, action, children, className }: SectionProps) {
  const id = useId()
  return (
    <section id={anchor} aria-labelledby={id} className={cn('scroll-mt-24 space-y-3', className)}>
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <div>
          <h2 id={id} className="text-xl font-semibold">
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

/** Rows between thin lines. */
export function RowList({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={cn('divide-y divide-sand-300 border-y border-sand-300', className)}>{children}</ul>
}
