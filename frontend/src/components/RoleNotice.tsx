import { Button, ButtonLink } from '@/components/ui/Button'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import type { Role } from '@/types/api'
import { dashboardPath } from '@/utils/roles'

/**
 * Somebody who is logged in wants to join again as somebody else. It says which
 * role this login has, why it stays, and how to get another account. Only the
 * person who is logged in sees it.
 */
export function RoleNotice({ role, invitedEmail }: { role: Role; invitedEmail?: string }) {
  const { t } = useI18n()
  const { signOut } = useAuth()
  return (
    <AuthLayout title={t('roleNotice.title')}>
      <div className="space-y-4">
        <p className="text-lg">{t('roleNotice.role', { role: t(`roles.${role}`) })}</p>
        <p>{t('roleNotice.why')}</p>
        <p>{invitedEmail ? t('roleNotice.invited', { email: invitedEmail }) : t('roleNotice.how')}</p>
        <ButtonLink to={dashboardPath(role)} size="lg" className="w-full">
          {t('roleNotice.open')}
        </ButtonLink>
        <Button variant="secondary" size="lg" className="w-full" onClick={() => void signOut()}>
          {t('roleNotice.other')}
        </Button>
      </div>
    </AuthLayout>
  )
}

