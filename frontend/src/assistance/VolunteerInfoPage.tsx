import { Navigate } from 'react-router-dom'
import { RoleNotice } from '@/components/RoleNotice'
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
  if (status === 'ready' && role) {
    const page = volunteerPath(role)
    // The accounts of a society's office and of the BenefitShare team stay separate from volunteering.
    return page ? <Navigate to={page} replace /> : <RoleNotice role={role} />
  }
  // After logging in or registering, the page for volunteers opens (utils/roles.ts).
  const remember = () => wantsToVolunteer.save('yes')
  return (
    <AuthLayout title={t('volunteer.publicTitle')} subtitle={t('volunteer.publicBody')} backTo="/">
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
            <ButtonLink to="/register?as=volunteer" size="lg" className="w-full" onClick={remember}>
              {t('volunteer.join')}
            </ButtonLink>
            <ButtonLink to="/login" variant="secondary" size="lg" className="w-full" onClick={remember}>
              {t('auth.login')}
            </ButtonLink>
            <p className="text-sm text-muted">{t('volunteer.haveAccount')}</p>
          </>
        )}
      </div>
    </AuthLayout>
  )
}
