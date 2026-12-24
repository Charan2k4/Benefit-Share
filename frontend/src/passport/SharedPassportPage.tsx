import { Printer } from 'lucide-react'
import { useParams } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { usePrivatePage } from '@/hooks/usePrivatePage'
import { AuthLayout } from '@/layouts/AuthLayout'
import { PassportView } from '@/passport/PassportView'
import { printPage } from '@/phone/phoneApp'
import { api } from '@/services/api'
import { formatDate } from '@/utils/money'

/** /passport/<token>: opened by a household with the link a worker sent. No account is needed. */
export function SharedPassportPage() {
  const { t, language } = useI18n()
  const { token = '' } = useParams()
  usePrivatePage()
  const { data, error, loading, reload } = useAsync(() => api.sharedPassport(token))

  if (loading && !data) {
    return (
      <AuthLayout title={t('passport.title')}>
        <Spinner />
      </AuthLayout>
    )
  }
  // An incomplete link (422) is as good as an old one.
  if (error?.status === 404 || error?.status === 422) {
    return (
      <AuthLayout title={t('passport.title')}>
        <Alert tone="warning" title={t('passport.gone')}>
          {t('passport.goneHint')}
        </Alert>
      </AuthLayout>
    )
  }
  if (error || !data) {
    return (
      <AuthLayout title={t('passport.title')}>
        <LoadError error={error!} onRetry={reload} />
      </AuthLayout>
    )
  }
  return (
    <AuthLayout title={t('passport.title')} subtitle={t('passport.publicHint', { name: data.worker_name, date: formatDate(data.expires_at, language) })}>
      <div className="space-y-5">
        <PassportView passport={data} />
        <p className="text-sm text-muted">{t('passport.publicNote')}</p>
        <Button variant="secondary" onClick={() => void printPage()} icon={<Printer className="size-5" aria-hidden />} className="print:hidden">
          {t('common.print')}
        </Button>
      </div>
    </AuthLayout>
  )
}
