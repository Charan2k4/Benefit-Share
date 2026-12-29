import { ClipboardList, House, MapPinHouse, UserRound, Users } from 'lucide-react'
import { FullPageSpinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { DashboardLayout, type NavItem } from '@/layouts/DashboardLayout'
import type { Office } from '@/office/useOffice'
import { api } from '@/services/api'
import type { OfficeHome } from '@/types/api'

const icon = 'size-6'

/**
 * Office helpers: the menu shows only what the administrator allowed. The server
 * checks every page again, so typing an address does not open more.
 */
export function OfficeLayout() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(api.officeHome)
  if (loading && !data) return <FullPageSpinner />
  if (error || !data) {
    return (
      <main className="mx-auto max-w-lg p-6">
        <LoadError error={error!} onRetry={reload} />
      </main>
    )
  }
  const may = (right: OfficeHome['rights'][number]) => data.status === 'active' && data.rights.includes(right)
  const nav: NavItem[] = [
    { to: '/office/dashboard', label: t('nav.home'), icon: <House className={icon} aria-hidden /> },
    ...(may('homes') ? [{ to: '/office/households', label: t('nav.homes'), icon: <MapPinHouse className={icon} aria-hidden /> }] : []),
    ...(may('workers') ? [{ to: '/office/workers', label: t('nav.agencyWorkers'), icon: <Users className={icon} aria-hidden /> }] : []),
    ...(may('report') ? [{ to: '/office/report', label: t('nav.reports'), icon: <ClipboardList className={icon} aria-hidden /> }] : []),
    { to: '/office/profile', label: t('nav.profile'), icon: <UserRound className={icon} aria-hidden /> },
  ]
  return <DashboardLayout base="/office" nav={nav} context={{ home: data, reload } satisfies Office} />
}
