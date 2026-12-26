import { RowLink } from '@/components/ui/RowLink'
import { RowList } from '@/components/ui/Section'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { closeAccountPath, numbersPath, volunteerPath } from '@/utils/roles'

/** On every profile page: the pages about the account itself. */
export function AccountLinks() {
  const { t } = useI18n()
  const { role } = useAuth()
  if (!role) return null
  return (
    <RowList>
      <li>
        <RowLink to={numbersPath(role)} title={t('numbers.title')}>
          {t('numbers.link')}
        </RowLink>
      </li>
      <li>
        <RowLink to={volunteerPath(role)} title={t('volunteer.title')}>
          {t('volunteer.hint')}
        </RowLink>
      </li>
      <li>
        <RowLink to="/privacy" title={t('legal.privacy')} />
      </li>
      <li>
        <RowLink to="/terms" title={t('legal.terms')} />
      </li>
      <li>
        <RowLink to={closeAccountPath(role)} title={t('closing.link')}>
          {t('closing.linkHint')}
        </RowLink>
      </li>
    </RowList>
  )
}
