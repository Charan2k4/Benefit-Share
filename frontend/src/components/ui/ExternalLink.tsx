import { ExternalLink as Icon } from 'lucide-react'
import type { ReactNode } from 'react'

/** A link to another website. It opens in its own tab, so the app stays where it is. */
export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-h-12 items-center gap-2 py-1 font-semibold text-brand-700 underline underline-offset-4 [overflow-wrap:anywhere]"
    >
      {children}
      <Icon className="size-5 shrink-0" aria-hidden />
    </a>
  )
}
