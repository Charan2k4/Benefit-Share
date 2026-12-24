import { useCallback, useState } from 'react'
import { useI18n } from '@/contexts/I18nContext'
import { AuthServiceError, type AuthErrorCode } from '@/services/authService'

/** Runs one Supabase Auth call and keeps its busy state and error. */
export function useAuthAction() {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState<AuthErrorCode | null>(null)

  const run = useCallback(async (action: () => Promise<void>): Promise<boolean> => {
    setBusy(true)
    setCode(null)
    try {
      await action()
      return true
    } catch (error) {
      setCode(error instanceof AuthServiceError ? error.code : 'unknown')
      return false
    } finally {
      setBusy(false)
    }
  }, [])

  return { busy, code, error: code ? t(`authErrors.${code}`) : null, clear: () => setCode(null), run }
}
