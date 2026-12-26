import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import { AuthLayout } from '@/layouts/AuthLayout'
import { useAgreement } from '@/legal/useAgreement'
import { api } from '@/services/api'

/** Once per version: people who joined before these texts existed, and everybody after an important change. */
export function TermsGate() {
  const { t } = useI18n()
  const { termsVersion, setProfile, signOut } = useAuth()
  const { agreed, box } = useAgreement()
  const { busy, error, run } = useSubmit()
  const accept = async () => {
    if (!agreed() || !termsVersion) return
    const profile = await run(() => api.acceptTerms(termsVersion))
    if (profile) setProfile(profile)
  }
  return (
    <AuthLayout
      title={t('terms.gateTitle')}
      subtitle={t('terms.gateHint')}
      footer={
        <Button variant="ghost" onClick={() => void signOut()}>
          {t('nav.logout')}
        </Button>
      }
    >
      <ul className="mb-6 divide-y divide-sand-300 border-y border-sand-300">
        <li className="py-3">{t('terms.point1')}</li>
        <li className="py-3">{t('terms.point2')}</li>
        <li className="py-3">{t('terms.point3')}</li>
      </ul>
      {box}
      {error && <Alert tone="error" className="mt-4">{error}</Alert>}
      <Button size="lg" className="mt-5 w-full" onClick={() => void accept()} loading={busy}>
        {t('terms.continue')}
      </Button>
    </AuthLayout>
  )
}
