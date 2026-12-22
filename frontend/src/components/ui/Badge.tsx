import type { ReactNode } from 'react'
import { cn } from '@/utils/cn'

type Tone = 'neutral' | 'success' | 'warning' | 'brand'

const tones: Record<Tone, string> = {
  neutral: 'bg-sand-100 text-muted',
  success: 'bg-emerald-100 text-emerald-800',
  warning: 'bg-marigold-100 text-marigold-800',
  brand: 'bg-brand-100 text-brand-800',
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', tones[tone])}>{children}</span>
}
