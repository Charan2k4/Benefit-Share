import { Navigate } from 'react-router-dom'
import { ButtonLink } from '@/components/ui/Button'
import { FullPageSpinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import { wantsToVolunteer } from '@/utils/remember'
import { volunteerPath } from '@/utils/roles'

/** /volunteer: what volunteers do. The link can be sent to anybody. */
export function VolunteerInfoPage() {
  const { t } = useI18n()
  const { status, role } = useAuth()
  if (status === 'loading') return <FullPageSpinner />
  if (status === 'ready' && role) return <Navigate to={volunteerPath(role)} replace />
  // After logging in or registering, the page for volunteers opens (utils/roles.ts).
  const remember = () => wantsToVolunteer.save('yes')
  return (
    <AuthLayout title={t('volunteer.publicTitle')} subtitle={t('volunteer.publicBody')}>
      <ol className="list-decimal space-y-2 pl-6">
        <li>{t('volunteer.step1')}</li>
        <li>{t('volunteer.step2')}</li>
        <li>{t('volunteer.step3')}</li>
      </ol>
      <div className="mt-8 space-y-3">
        {status === 'needs-onboarding' ? (
          <ButtonLink to="/onboarding" size="lg" className="w-full" onClick={remember}>
            {t('connect.continue')}
          </ButtonLink>
        ) : (
          <>
            {/* A household account needs no approval, and everything in it is optional. */}
            <ButtonLink to="/login?for=employer" size="lg" className="w-full" onClick={remember}>
              {t('volunteer.withPhone')}
            </ButtonLink>
            <ButtonLink to="/register?as=volunteer" variant="secondary" size="lg" className="w-full" onClick={remember}>
              {t('register.chooseTitle')}
            </ButtonLink>
          </>
        )}
      </div>
    </AuthLayout>
  )
}
