import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '@/services/apiClient'
import { connection } from '@/services/connection'

interface AsyncState<T> {
  data: T | null
  error: ApiError | null
  loading: boolean
  reload: () => void
  setData: (data: T) => void
}

/**
 * Load data once on mount (and on reload), tracking loading and errors. When a
 * reload fails because the connection broke, the page keeps what it has, and
 * it loads again as soon as the server is back.
 */
export function useAsync<T>(loader: () => Promise<T>): AsyncState<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const loaderRef = useRef(loader)
  loaderRef.current = loader
  const hasData = useRef(false)
  const reload = useCallback(() => setAttempt((n) => n + 1), [])

  useEffect(() => {
    let active = true
    setLoading(true)
    loaderRef
      .current()
      .then((result) => {
        if (!active) return
        hasData.current = true
        setData(result)
        setError(null)
      })
      .catch((err: unknown) => {
        if (!active) return
        const problem = err instanceof ApiError ? err : new ApiError(0, 'unknown', 'Unexpected error')
        if (hasData.current && problem.code === 'network_error') return
        setError(problem)
      })
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [attempt])

  useEffect(() => connection.onReturn(reload), [reload])

  return { data, error, loading, reload, setData }
}
