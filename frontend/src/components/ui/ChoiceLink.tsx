import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/utils/cn'

const box =
  'flex min-h-20 w-full items-center justify-between gap-3 rounded-2xl border-2 border-sand-200 bg-white px-5 py-4 text-left shadow-sm transition-colors hover:border-brand-600 hover:bg-brand-50'

interface ChoiceProps {
  title: string
  hint?: string
  icon?: ReactNode
  /** The choice most people need. */
  main?: boolean
}

function Body({ title, hint, icon }: ChoiceProps) {
  return (
    <>
      <span className="flex items-center gap-4">
        {icon && <span className="shrink-0 text-brand-700">{icon}</span>}
        <span>
          <span className="block text-lg font-bold text-ink">{title}</span>
          {hint && <span className="block text-sm text-muted">{hint}</span>}
        </span>
      </span>
      <ChevronRight className="size-6 shrink-0 text-muted" aria-hidden />
    </>
  )
}

/** One large answer to a question like "Who are you?". */
export function ChoiceLink({ to, main, ...props }: ChoiceProps & { to: string }) {
  return (
    <Link to={to} className={cn(box, main && 'border-brand-700')}>
      <Body {...props} />
    </Link>
  )
}

/**
 * `chosen` marks the answer that was given before. The second click of a double
 * tap does not count: it would answer the next question, which appears in the same place.
 */
export function ChoiceButton({ onClick, main, chosen, disabled, ...props }: ChoiceProps & { onClick: () => void; chosen?: boolean; disabled?: boolean }) {
  return (
    <button type="button" onClick={(event) => event.detail < 2 && onClick()} disabled={disabled} aria-pressed={chosen} className={cn(box, (main || chosen) && 'border-brand-700', chosen && 'bg-brand-50')}>
      <Body {...props} />
    </button>
  )
}
