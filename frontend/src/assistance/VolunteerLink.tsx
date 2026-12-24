import { RowList } from '@/components/ui/Card'
import { RowLink } from '@/components/ui/RowLink'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { volunteerPath } from '@/utils/roles'

/** On every profile page: the way to the page for volunteers. */
export function VolunteerLink() {
  const { t } = useI18n()
  const { role } = useAuth()
  if (!role) return null
  return (
    <RowList>
      <li>
        <RowLink to={volunteerPath(role)} title={t('volunteer.title')}>
          {t('volunteer.hint')}
        </RowLink>
      </li>
    </RowList>
  )
}
