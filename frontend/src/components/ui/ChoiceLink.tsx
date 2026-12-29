import { Check, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/utils/cn'

/** A row between thin lines, large enough for a thumb. */
const row =
  'flex min-h-14 w-full items-center justify-between gap-3 border-t border-sand-300 py-3 text-left transition-colors last:border-b hover:bg-sand-100 disabled:opacity-60'

interface ChoiceProps {
  title: string
  hint?: string
  icon?: ReactNode
}

function Body({ title, hint, icon }: ChoiceProps) {
  return (
    <span className="flex min-w-0 items-center gap-4">
      {icon && <span className="shrink-0 text-brand-700">{icon}</span>}
      <span className="min-w-0">
        <span className="block text-lg font-semibold text-brand-700">{title}</span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
    </span>
  )
}

/** One answer to a question like "Who are you?", or a way into a part of the app. */
export function ChoiceLink({ to, ...props }: ChoiceProps & { to: string }) {
  return (
    <Link to={to} className={row}>
      <Body {...props} />
      <ChevronRight className="size-6 shrink-0 text-muted" aria-hidden />
    </Link>
  )
}

/**
 * `chosen` marks the answer that was given before. The second click of a double
 * tap does not count: it would answer the next question, which appears in the same place.
 */
export function ChoiceButton({ onClick, chosen, disabled, ...props }: ChoiceProps & { onClick: () => void; chosen?: boolean; disabled?: boolean }) {
  return (
    <button type="button" onClick={(event) => event.detail < 2 && onClick()} disabled={disabled} aria-pressed={chosen} className={cn(row, chosen && 'bg-brand-50')}>
      <Body {...props} />
      {chosen && <Check className="mr-2 size-6 shrink-0 text-brand-700" aria-hidden />}
    </button>
  )
}
