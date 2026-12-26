import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/utils/cn'

type Tone = 'info' | 'warning' | 'success' | 'error'

const tones: Record<Tone, { box: string; icon: ReactNode }> = {
  info: { box: 'border-brand-200 bg-brand-50 text-brand-800', icon: <Info className="mt-0.5 size-6 shrink-0" aria-hidden /> },
  warning: {
    box: 'border-terracotta-500 bg-terracotta-50 text-terracotta-800',
    icon: <AlertTriangle className="mt-0.5 size-6 shrink-0" aria-hidden />,
  },
  success: { box: 'border-brand-300 bg-white text-brand-800', icon: <CheckCircle2 className="mt-0.5 size-6 shrink-0" aria-hidden /> },
  error: { box: 'border-danger-600 bg-danger-50 text-danger-900', icon: <XCircle className="mt-0.5 size-6 shrink-0" aria-hidden /> },
}

interface AlertProps {
  tone?: Tone
  title?: string
  children?: ReactNode
  className?: string
}

export function Alert({ tone = 'info', title, children, className }: AlertProps) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cn('flex gap-3 rounded-lg border p-4', tones[tone].box, className)}>
      {tones[tone].icon}
      <div className="min-w-0 space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div>{children}</div>}
      </div>
    </div>
  )
}
