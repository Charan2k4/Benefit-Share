import { AccountLinks } from '@/account/AccountLinks'
import { LoginDetailsCard } from '@/account/LoginDetailsCard'
import { AccountDetailsForm } from '@/components/forms/AccountDetailsForm'
import { LogoutButton } from '@/components/LogoutButton'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { PageTitle } from '@/dashboards/PageStates'
import { MessagesCard } from '@/notifications/MessagesCard'
import { InstallApp } from '@/phone/InstallApp'

/** The profile of volunteers, office helpers and the BenefitShare team: only the account itself. */
export function SimpleProfilePage() {
  const { t } = useI18n()
  const { profile } = useAuth()
  if (!profile) return null
  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title={t('profile.myProfile')} subtitle={t('profile.hint')} />
      <AccountDetailsForm profile={profile} />
      <LoginDetailsCard profile={profile} />
      {profile.role !== 'operator' && <MessagesCard key={String(profile.phone_verified)} />}
      <AccountLinks />
      <InstallApp />
      <LogoutButton />
    </div>
  )
}
