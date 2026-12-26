import { useEffect } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { ButtonLink } from '@/components/ui/Button'
import { FullPageSpinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import { cleanHouseholdCode } from '@/utils/householdCode'
import { invitedTo, isHouseholdCode } from '@/utils/remember'
import { DASHBOARD_PATH } from '@/utils/roles'

/**
 * /connect/ABCD2345: opened by a household's QR code or WhatsApp link. Nothing
 * about the household is shown here; the worker logs in first.
 */
export function ConnectPage() {
  const { t } = useI18n()
  const { status, role } = useAuth()
  const code = cleanHouseholdCode(useParams().code ?? '')
  const valid = isHouseholdCode(code)
  // Other roles cannot use it, so for them nothing is remembered.
  const keep = valid && (status === 'signed-out' || status === 'needs-onboarding')

  useEffect(() => {
    if (keep) invitedTo.save(code)
  }, [keep, code])

  if (status === 'loading') return <FullPageSpinner />
  if (valid && status === 'ready' && role === 'worker') return <Navigate to={`/worker/work?code=${code}`} replace />

  if (!valid) {
    return (
      <AuthLayout title={t('connect.title')}>
        <Alert tone="warning">{t('connect.invalid')}</Alert>
        <ButtonLink to="/" size="lg" className="mt-6 w-full">
          {t('nav.goHome')}
        </ButtonLink>
      </AuthLayout>
    )
  }
  if (status === 'ready' && role) {
    return (
      <AuthLayout title={t('connect.title')}>
        <Alert>{t('connect.onlyWorkers', { role: t(`roles.${role}`) })}</Alert>
        <ButtonLink to={DASHBOARD_PATH[role]} size="lg" className="mt-6 w-full">
          {t('nav.goToDashboard')}
        </ButtonLink>
      </AuthLayout>
    )
  }
  return (
    <AuthLayout title={t('connect.title')} subtitle={t('connect.body')}>
      <ButtonLink to={status === 'needs-onboarding' ? '/onboarding' : '/login?for=worker'} size="lg" className="w-full">
        {t('connect.continue')}
      </ButtonLink>
    </AuthLayout>
  )
}
