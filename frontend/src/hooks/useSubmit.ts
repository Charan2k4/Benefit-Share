import { useCallback, useState } from 'react'
import { useI18n } from '@/contexts/I18nContext'

/**
 * Tracks one form action: busy state and the translated error message. `run`
 * resolves to the result, or undefined when the call failed (the error is
 * then in `error`), so callers never need their own try/catch.
 */
export function useSubmit() {
  const { tError } = useI18n()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(
    async <T>(action: () => Promise<T>): Promise<T | undefined> => {
      setBusy(true)
      setError(null)
      try {
        return await action()
      } catch (err) {
        setError(tError(err))
        return undefined
      } finally {
        setBusy(false)
      }
    },
    [tError],
  )

  return { busy, error, setError, run }
}
