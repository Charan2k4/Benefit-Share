import { Building2, House, UserRound, UsersRound } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { PhoneCodeForm } from '@/account/PhoneCodeForm'
import { Button } from '@/components/ui/Button'
import { ChoiceButton } from '@/components/ui/ChoiceLink'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import { EmployerForm, InvitedAdminForm, WorkerForm } from '@/pages/onboarding/AccountForms'
import { AgencyApplicationForm, ApplicationWaiting, SocietyApplicationForm } from '@/pages/onboarding/Application'
import { RecoveryForm, RecoveryWaiting } from '@/pages/onboarding/Recovery'
import { api } from '@/services/api'
import type { InvitationCheck, OrganisationKind, PublicRole } from '@/types/api'
import { inviteStorage } from '@/utils/inviteStorage'
import { accountChoice, invitedTo } from '@/utils/remember'

type AccountType = PublicRole | OrganisationKind

const ACCOUNT_TYPES: AccountType[] = ['worker', 'employer', 'society', 'staffing_agency']
const icon = 'size-8'

/** What this person already told us: a household's link, the first page, or the registration form. */
function knownAccountType(signupHints: Record<string, unknown>): AccountType | null {
  if (invitedTo.read()) return 'worker'
  const known = signupHints.requested_account_type ?? accountChoice.read()
  return ACCOUNT_TYPES.find((type) => type === known) ?? null
}

/**
 * The step between "logged in" and "has an account". Everybody may join with a
 * mobile number; workers must have one. The server checks the rules again.
 */
export function OnboardingPage() {
  const { t } = useI18n()
  const { confirmed, application, recovery, signupHints, refreshProfile, signOut } = useAuth()
  const [inviteToken, setInviteToken] = useState(() => inviteStorage.read())
  const [invitation, setInvitation] = useState<InvitationCheck | null>(null)
  const [inviteProblem, setInviteProblem] = useState(false)
  const [choice, setChoice] = useState(() => knownAccountType(signupHints))
  const [oldAccount, setOldAccount] = useState(false)
  const [startFresh, setStartFresh] = useState(false)

  useEffect(() => {
    if (!inviteToken) return
    api
      .checkInvitation(inviteToken)
      .then(setInvitation)
      .catch(() => {
        inviteStorage.clear()
        setInviteToken(null)
        setInviteProblem(true)
      })
  }, [inviteToken])

  const page = (title: string, body: ReactNode, subtitle?: string) => (
    <AuthLayout
      title={title}
      subtitle={subtitle}
      footer={
        <Button variant="ghost" onClick={() => void signOut()}>
          {t('nav.logout')}
        </Button>
      }
    >
      {body}
    </AuthLayout>
  )

  if (application?.status === 'pending') return page(t('waiting.applicationTitle'), <ApplicationWaiting application={application} />)
  if (recovery?.status === 'pending' && !startFresh) {
    return page(t('waiting.recoveryTitle'), <RecoveryWaiting recovery={recovery} onStartFresh={() => setStartFresh(true)} />)
  }

  if (inviteToken) {
    return page(
      t('society.registerTitle'),
      invitation ? <InvitedAdminForm invitation={invitation} token={inviteToken} /> : <Spinner label={t('society.checkingInvite')} />,
    )
  }

  const back = () => setChoice(null)

  if (choice === 'worker') {
    if (!confirmed.phone) {
      return page(t('onboarding.verifyPhoneTitle'), <PhoneCodeForm purpose="change" onVerified={refreshProfile} onCancel={back} />, t('onboarding.verifyPhoneHint'))
    }
    if (oldAccount) return page(t('recovery.title'), <RecoveryForm rejected={recovery} onCancel={() => setOldAccount(false)} />, t('recovery.hint'))
    return page(t('onboarding.workerTitle'), <WorkerForm rejectedRecovery={recovery} onOldAccount={() => setOldAccount(true)} onBack={back} />)
  }
  if (choice === 'employer') return page(t('onboarding.employerTitle'), <EmployerForm onBack={back} />)
  if (choice === 'society') {
    return page(t('apply.societyTitle'), <SocietyApplicationForm rejected={application} onBack={back} />, t('apply.hint'))
  }
  if (choice === 'staffing_agency') {
    return page(t('apply.agencyTitle'), <AgencyApplicationForm rejected={application} onBack={back} />, t('apply.hint'))
  }

  return page(
    t('landing.who'),
    <div className="space-y-3">
      {inviteProblem && <p className="font-medium text-danger-800">{t('society.inviteInvalid')}</p>}
      <ChoiceButton onClick={() => setChoice('worker')} icon={<UserRound className={icon} aria-hidden />} title={t('landing.worker')} />
      <ChoiceButton onClick={() => setChoice('employer')} icon={<House className={icon} aria-hidden />} title={t('landing.employer')} />
      <ChoiceButton onClick={() => setChoice('society')} icon={<Building2 className={icon} aria-hidden />} title={t('register.society')} />
      <ChoiceButton onClick={() => setChoice('staffing_agency')} icon={<UsersRound className={icon} aria-hidden />} title={t('register.agency')} />
    </div>,
  )
}
