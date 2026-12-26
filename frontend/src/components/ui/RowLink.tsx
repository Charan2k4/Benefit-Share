import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

/** One tappable row: a title, details below it, and an arrow. */
export function RowLink({ to, title, children }: { to: string; title: ReactNode; children?: ReactNode }) {
  return (
    <Link to={to} className="flex min-h-14 items-center justify-between gap-3 py-3 hover:bg-sand-100">
      <div className="min-w-0">
        <p className="font-semibold text-brand-700">{title}</p>
        {children && <div className="text-sm text-muted">{children}</div>}
      </div>
      <ChevronRight className="size-6 shrink-0 text-muted" aria-hidden />
    </Link>
  )
}
