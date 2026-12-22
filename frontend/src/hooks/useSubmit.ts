import { useCallback, useState } from 'react'
import { ApiError } from '@/services/apiClient'

/**
 * Tracks one form action: busy state and the server's error message. `run`
 * resolves to the result, or undefined when the call failed (the error is
 * then in `error`), so callers never need their own try/catch.
 */
export function useSubmit(fallbackMessage: string) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(
    async <T>(action: () => Promise<T>): Promise<T | undefined> => {
      setBusy(true)
      setError(null)
      try {
        return await action()
      } catch (err) {
        setError(err instanceof ApiError ? err.message : fallbackMessage)
        return undefined
      } finally {
        setBusy(false)
      }
    },
    [fallbackMessage],
  )

  return { busy, error, setError, run }
}
