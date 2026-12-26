import { useCallback, useState } from 'react'
import { drafts } from '@/utils/drafts'

/**
 * State of a long form that survives a reload of the page (see utils/drafts.ts).
 * `restored` is true when something typed earlier was put back.
 */
export function useDraft<T extends object>(name: string, initial: () => T) {
  const [first] = useState(() => drafts.read<Partial<T>>(name))
  const [value, setValue] = useState<T>(() => ({ ...initial(), ...first }))
  const update = useCallback(
    (change: Partial<T>) =>
      setValue((current) => {
        const next = { ...current, ...change }
        drafts.save(name, next)
        return next
      }),
    [name],
  )
  const clear = useCallback(() => drafts.clear(name), [name])
  return { value, update, clear, restored: first !== null }
}
