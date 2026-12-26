import type { ReactNode } from 'react'

/** One number with its label, for overview pages. */
export function Figure({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="border-t border-sand-300 pt-3">
      <p className="text-3xl font-semibold tabular-nums text-brand-700">{value}</p>
      <p className="text-sm">{label}</p>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  )
}
