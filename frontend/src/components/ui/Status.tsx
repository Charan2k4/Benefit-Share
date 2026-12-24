import type { ReactNode } from 'react'
import { cn } from '@/utils/cn'

export type StatusTone = 'neutral' | 'success' | 'warning' | 'error'

const tones: Record<StatusTone, string> = {
  neutral: 'text-muted',
  success: 'text-emerald-800',
  warning: 'text-marigold-800',
  error: 'text-red-800',
}

/**
 * A status written as a short sentence ("Your request is waiting for
 * approval."). The words carry the meaning; colour only supports them.
 */
export function StatusText({ tone = 'neutral', className, children }: { tone?: StatusTone; className?: string; children: ReactNode }) {
  return <p className={cn('text-sm font-medium', tones[tone], className)}>{children}</p>
}
