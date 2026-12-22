import { HandHeart } from 'lucide-react'
import { APP_NAME } from '@/utils/env'

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 font-bold text-brand-800">
      <span className="rounded-xl bg-brand-700 p-1.5 text-sand-50">
        <HandHeart className="size-5" aria-hidden />
      </span>
      {!compact && <span className="text-lg tracking-tight">{APP_NAME}</span>}
    </span>
  )
}
