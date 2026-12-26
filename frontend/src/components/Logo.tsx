import { HandHeart } from 'lucide-react'
import { APP_NAME } from '@/utils/env'
import { cn } from '@/utils/cn'

/** `narrow` hides the name on very small screens, where the header is crowded. */
export function Logo({ narrow = false }: { narrow?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 font-semibold text-brand-800">
      <span className="rounded-lg bg-brand-700 p-1.5 text-sand-50">
        <HandHeart className="size-6" aria-hidden />
      </span>
      <span className={cn('text-lg tracking-tight', narrow && 'sr-only min-[380px]:not-sr-only')}>{APP_NAME}</span>
    </span>
  )
}
