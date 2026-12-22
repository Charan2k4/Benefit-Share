import { useEffect } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'

/** Applies the language saved in the user's profile once it is loaded or changed. */
export function LanguageSync() {
  const { profile } = useAuth()
  const { setLanguage } = useI18n()
  const preferred = profile?.preferred_language
  useEffect(() => {
    if (preferred) setLanguage(preferred)
  }, [preferred, setLanguage])
  return null
}
