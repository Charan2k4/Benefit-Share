import { Building2, HandHelping, House, UserRound, UsersRound } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { PhoneCodeForm } from '@/account/PhoneCodeForm'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { ChoiceButton } from '@/components/ui/ChoiceLink'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { AuthLayout } from '@/layouts/AuthLayout'
import { EmployerForm, InvitedForm, VolunteerForm, WorkerForm } from '@/pages/onboarding/AccountForms'
import { AgencyApplicationForm, ApplicationWaiting, RejectedNote } from '@/pages/onboarding/Application'
import { RecoveryForm, RecoveryWaiting } from '@/pages/onboarding/Recovery'
import { BadInvitation } from '@/pages/RegisterInvitedPage'
import { SocietyByInvitation } from '@/pages/RegisterPage'
import { api } from '@/services/api'
import { ApiError } from '@/services/apiClient'
import type { InvitationCheck } from '@/types/api'
import { inviteStorage } from '@/utils/inviteStorage'
import { accountChoice, invitedTo } from '@/utils/remember'

const ACCOUNT_TYPES = ['worker', 'employer', 'society', 'staffing_agency', 'volunteer'] as const
type AccountType = (typeof ACCOUNT_TYPES)[number]
type EmailAccount = Exclude<AccountType, 'worker' | 'society'>

const icon = 'size-7'

/** What this person already told us: a household's link, the registration form, or the first page. */
function knownAccountType(signupHints: Record<string, unknown>): AccountType | null {
  if (invitedTo.read()) return 'worker'
  const known = signupHints.requested_account_type ?? accountChoice.read()
  return ACCOUNT_TYPES.find((type) => type === known) ?? null
}

/** Logged in with a mobile number, but this kind of account needs an email. */
function NeedsEmail({ type, onBack }: { type: EmailAccount; onBack: () => void }) {
  const { t } = useI18n()
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const join = async () => {
    await signOut(null)
    navigate(`/register?as=${type}`, { replace: true })
  }
  return (
    <div className="space-y-3">
      <Button size="lg" className="w-full" onClick={() => void join()}>
        {t('onboarding.joinWithEmail')}
      </Button>
      <Button variant="ghost" className="w-full" onClick={onBack}>
        {t('common.back')}
      </Button>
    </div>
  )
}

/**
 * The step between "logged in" and "has an account": workers with a mobile
 * number, everybody else with an email. The server checks the rules again.
 */
export function OnboardingPage() {
  const { t } = useI18n()
  const { confirmed, application, recovery, signupHints, refreshProfile, signOut } = useAuth()
  const [invite, setInvite] = useState(() => inviteStorage.read())
  const [invitation, setInvitation] = useState<InvitationCheck | null>(null)
  const [inviteProblem, setInviteProblem] = useState<ApiError | null>(null)
  const [choice, setChoice] = useState(() => knownAccountType(signupHints))
  const [oldAccount, setOldAccount] = useState(false)
  const [startFresh, setStartFresh] = useState(false)

  useEffect(() => {
    if (!invite) return
    api
      .checkInvitation(invite.token, invite.kind)
      .then(setInvitation)
      .catch((problem: unknown) => {
        inviteStorage.clear()
        setInvite(null)
        setInviteProblem(problem instanceof ApiError ? problem : new ApiError(0, 'unknown', t('society.inviteInvalid')))
      })
  }, [invite, t])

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

  if (invite) {
    const title = t(invite.kind === 'office_helper' ? 'office.registerTitle' : 'society.registerTitle')
    if (!invitation) return page(title, <Spinner label={t('society.checkingInvite')} />)
    if (invitation.invited_email.toLowerCase() !== confirmed.email?.toLowerCase()) {
      const ignore = () => {
        inviteStorage.clear()
        setInvite(null)
      }
      return page(
        title,
        <div className="space-y-5">
          <Alert tone="warning" title={t('society.otherEmail', { email: invitation.invited_email })}>
            {t('society.otherEmailHint')}
          </Alert>
          <Button variant="secondary" className="w-full" onClick={ignore}>
            {t('society.ignoreInvite')}
          </Button>
        </div>,
      )
    }
    return page(title, <InvitedForm invitation={invitation} invite={invite} />)
  }

  const back = () => setChoice(null)

  if (choice === 'worker') {
    if (!confirmed.phone) {
      return page(t('onboarding.verifyPhoneTitle'), <PhoneCodeForm purpose="change" onVerified={refreshProfile} onCancel={back} />, t('onboarding.verifyPhoneHint'))
    }
    if (oldAccount) return page(t('recovery.title'), <RecoveryForm rejected={recovery} onCancel={() => setOldAccount(false)} />, t('recovery.hint'))
    return page(t('onboarding.workerTitle'), <WorkerForm rejectedRecovery={recovery} onOldAccount={() => setOldAccount(true)} onBack={back} />)
  }
  if (choice === 'society') {
    return page(
      t('register.society'),
      <div className="space-y-5">
        <RejectedNote application={application} />
        <SocietyByInvitation />
        <Button variant="secondary" className="w-full" onClick={back}>
          {t('common.back')}
        </Button>
      </div>,
      t('register.society.why'),
    )
  }
  if (choice && !confirmed.email) return page(t('onboarding.needsEmail'), <NeedsEmail type={choice} onBack={back} />, t('onboarding.needsEmailHint'))
  if (choice === 'employer') return page(t('onboarding.employerTitle'), <EmployerForm onBack={back} />, t('onboarding.employerHint'))
  if (choice === 'volunteer') return page(t('onboarding.volunteerTitle'), <VolunteerForm onBack={back} />, t('onboarding.volunteerHint'))
  if (choice === 'staffing_agency') {
    return page(t('apply.agencyTitle'), <AgencyApplicationForm rejected={application} onBack={back} />, t('apply.hint'))
  }

  return page(
    t('landing.who'),
    <div className="space-y-4">
      {inviteProblem && <BadInvitation problem={inviteProblem} />}
      <div>
        <ChoiceButton onClick={() => setChoice('worker')} icon={<UserRound className={icon} aria-hidden />} title={t('landing.worker')} />
        <ChoiceButton onClick={() => setChoice('employer')} icon={<House className={icon} aria-hidden />} title={t('landing.employer')} />
        <ChoiceButton onClick={() => setChoice('staffing_agency')} icon={<UsersRound className={icon} aria-hidden />} title={t('register.agency')} />
        <ChoiceButton onClick={() => setChoice('society')} icon={<Building2 className={icon} aria-hidden />} title={t('register.society')} />
        <ChoiceButton onClick={() => setChoice('volunteer')} icon={<HandHelping className={icon} aria-hidden />} title={t('landing.volunteer')} />
      </div>
    </div>,
    t('onboarding.chooseHint'),
  )
}
