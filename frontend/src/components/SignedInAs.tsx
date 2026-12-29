import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { cn } from '@/utils/cn'

/** "Signed in as: Worker". The role comes from the server with the profile (GET /me), never from this browser. */
export function SignedInAs({ className }: { className?: string }) {
  const { t } = useI18n()
  const { role } = useAuth()
  if (!role) return null
  return <p className={cn('text-sm text-muted print:hidden', className)}>{t('account.signedInAs', { role: t(`roles.${role}`) })}</p>
}
