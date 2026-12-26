import { Block } from '@/components/ui/Section'
import { useMessageText } from '@/notifications/text'
import type { MoneyPlan } from '@/types/api'

/** Short sentences worked out by the server from the worker's own numbers. */
export function Tips({ tips }: { tips: MoneyPlan['suggestions'] }) {
  const text = useMessageText()
  return (
    <Block>
      <ul className="space-y-3">
        {tips.map((tip) => (
          <li key={tip.code + (tip.params.goal ?? '')}>{text('tip', tip.code, tip.params, '')}</li>
        ))}
      </ul>
    </Block>
  )
}
