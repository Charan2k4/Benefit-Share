import { Building2, House, UserRound } from 'lucide-react'
import { ChoiceLink } from '@/components/ui/ChoiceLink'
import { useI18n } from '@/contexts/I18nContext'

const icon = 'size-7'

/** The one question that decides how somebody logs in or joins: workers by mobile number, everybody else by email. */
export function WhoAreYou() {
  const { t } = useI18n()
  return (
    <div>
      <ChoiceLink to="/login?for=worker" icon={<UserRound className={icon} aria-hidden />} title={t('landing.worker')} hint={t('landing.workerHint')} />
      <ChoiceLink to="/login?for=employer" icon={<House className={icon} aria-hidden />} title={t('landing.employer')} hint={t('landing.employerHint')} />
      <ChoiceLink to="/login?for=organisation" icon={<Building2 className={icon} aria-hidden />} title={t('landing.organisation')} hint={t('landing.organisationHint')} />
    </div>
  )
}
