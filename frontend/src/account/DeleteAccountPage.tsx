import { Navigate } from 'react-router-dom'
import { ChoiceLink } from '@/components/ui/ChoiceLink'
import { Block } from '@/components/ui/Section'
import { FullPageSpinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import { env } from '@/utils/env'
import { closeAccountPath } from '@/utils/roles'

/**
 * /delete-account: how to close an account, open to everybody and without the
 * phone app. Google Play and the App Store ask for such an address. Each link
 * asks for the login first, because only the person can close the account.
 */
export function DeleteAccountPage() {
  const { t } = useI18n()
  const { status, role } = useAuth()
  if (status === 'loading') return <FullPageSpinner />
  if (status === 'ready' && role && role !== 'operator') return <Navigate to={closeAccountPath(role)} replace />

  const parts = [
    [t('closing.deleted'), t('closing.deletedBody')],
    [t('closing.kept'), t('closing.keptBody')],
    [t('closing.when'), t('closing.whenBody')],
  ]
  const contact = env.operator.grievanceContact
  return (
    <AuthLayout title={t('closing.publicTitle')} subtitle={t('closing.publicHint')} backTo="/">
      <h2 className="text-xl font-semibold">{t('landing.who')}</h2>
      <div className="mt-2">
        <ChoiceLink to={closeAccountPath('worker')} title={t('landing.worker')} hint={t('closing.publicWorker')} />
        <ChoiceLink to={closeAccountPath('employer')} title={t('landing.employer')} hint={t('closing.publicEmail')} />
        <ChoiceLink to={closeAccountPath('society_admin')} title={t('landing.organisation')} hint={t('closing.publicEmail')} />
        <ChoiceLink to={closeAccountPath('volunteer')} title={t('roles.volunteer')} hint={t('closing.publicEmail')} />
      </div>
      <div className="mt-8 space-y-6">
        {parts.map(([title, text]) => (
          <Block key={title}>
            <h2 className="text-lg font-semibold">{title}</h2>
            <p className="mt-1">{text}</p>
          </Block>
        ))}
        <p className="text-muted">
          {t('closing.publicLost')}
          {contact && ` ${contact}`}
        </p>
      </div>
    </AuthLayout>
  )
}
