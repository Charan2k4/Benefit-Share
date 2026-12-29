import { Building2, House, UserRound, UsersRound } from 'lucide-react'
import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { ChoiceButton } from '@/components/ui/ChoiceLink'
import { FullPageSpinner, Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { AuthLayout } from '@/layouts/AuthLayout'
import { api } from '@/services/api'
import type { Role } from '@/types/api'
import { startPath } from '@/utils/roles'

const icons: Partial<Record<Role, ReactNode>> = {
  worker: <UserRound className="size-8" aria-hidden />,
  employer: <House className="size-8" aria-hidden />,
  society_admin: <Building2 className="size-8" aria-hidden />,
  staffing_agency: <UsersRound className="size-8" aria-hidden />,
}

/** First page of the demo website: choose a sample person. There is no login, and nothing can be changed. */
export function DemoStartPage() {
  const { t } = useI18n()
  const { status, role, startDemo } = useAuth()
  const { data, error, reload } = useAsync(api.demoPeople)
  const { busy, error: startError, run } = useSubmit()
  if (status === 'loading') return <FullPageSpinner />
  if (status === 'ready' && role) return <Navigate to={startPath(role)} replace />
  return (
    <AuthLayout title={t('demo.title')} subtitle={t('demo.subtitle')}>
      {error ? (
        <LoadError error={error} onRetry={reload} />
      ) : !data ? (
        <Spinner />
      ) : data.length === 0 ? (
        <Alert tone="warning">{t('demo.unavailable')}</Alert>
      ) : (
        <div className="space-y-3">
          {data.map((person) => (
            <ChoiceButton
              key={person.role}
              icon={icons[person.role]}
              title={person.name}
              hint={t(`roles.${person.role}`)}
              disabled={busy}
              onClick={() => void run(() => startDemo(person.role))}
            />
          ))}
        </div>
      )}
      {startError && <Alert tone="error" className="mt-4">{startError}</Alert>}
    </AuthLayout>
  )
}
