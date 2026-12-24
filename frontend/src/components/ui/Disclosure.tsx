import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'

/**
 * A section that opens when tapped. Keeps long pages short: the details that
 * people need only sometimes stay one tap away.
 */
export function Disclosure({
  title,
  summary,
  open,
  onOpen,
  children,
}: {
  title: string
  summary?: ReactNode
  open?: boolean
  /** Called when it opens, for content that is loaded only when needed. */
  onOpen?: () => void
  children: ReactNode
}) {
  return (
    <details
      open={open}
      onToggle={onOpen && ((event) => event.currentTarget.open && onOpen())}
      className="group rounded-2xl border border-sand-200 bg-white shadow-sm"
    >
      <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-5 py-3 hover:bg-sand-50 [&::-webkit-details-marker]:hidden">
        <span>
          <span className="block text-lg font-bold text-ink">{title}</span>
          {summary && <span className="block text-sm text-muted">{summary}</span>}
        </span>
        <ChevronDown className="size-6 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t border-sand-200 px-5 py-5">{children}</div>
    </details>
  )
}
