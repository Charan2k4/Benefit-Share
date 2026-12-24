import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/utils/cn'

/** A link within a page: underlined words, tall enough to tap. */
export function TextLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  return (
    <Link to={to} className={cn('inline-flex min-h-12 items-center font-semibold text-brand-700 underline underline-offset-4', className)}>
      {children}
    </Link>
  )
}
