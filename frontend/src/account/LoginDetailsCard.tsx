import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { PhoneCodeForm } from '@/account/PhoneCodeForm'
import { useAuthAction } from '@/account/useAuthAction'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, SectionHeader } from '@/components/ui/Section'
import { TextField } from '@/components/ui/Field'
import { StatusText } from '@/components/ui/Status'
import { TextLink } from '@/components/ui/TextLink'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { signOutOtherDevices, startEmailChange } from '@/services/authService'
import type { Profile } from '@/types/api'
import { formatPhone } from '@/utils/phone'
import { emailOnlySchema, type EmailOnlyValues } from '@/utils/validation'

/** Add or change the email. It counts only after the link in the email is opened. */
function EmailForm({ onDone, onCancel }: { onDone: (email: string) => void; onCancel: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useAuthAction()
  const { register, handleSubmit, formState } = useForm<EmailOnlyValues>({ resolver: zodResolver(emailOnlySchema) })
  const onSubmit = handleSubmit(async ({ email }) => {
    if (await run(() => startEmailChange(email))) onDone(email)
  })
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <TextField label={t('fields.email')} type="email" autoComplete="email" inputMode="email" error={formState.errors.email?.message} {...register('email')} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy}>
          {t('login.sendEmailLink')}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

/** Mobile number and email: how this person logs in and gets back in. */
export function LoginDetailsCard({ profile }: { profile: Profile }) {
  const { t } = useI18n()
  const { refreshProfile } = useAuth()
  const [editing, setEditing] = useState<'phone' | 'email' | null>(null)
  const [phoneSaved, setPhoneSaved] = useState(false)
  const [linkSentTo, setLinkSentTo] = useState<string | null>(null)
  const isWorker = profile.role === 'worker'

  const phoneVerified = async () => {
    // Whoever still has the old phone must not stay logged in.
    if (profile.phone_verified) await signOutOtherDevices().catch(() => undefined)
    await refreshProfile()
    setEditing(null)
    setPhoneSaved(true)
  }

  return (
    <Block>
      <SectionHeader title={t('login.detailsTitle')} />

      <div className="space-y-2">
        <h3 className="font-semibold">{t('fields.phone')}</h3>
        {editing === 'phone' ? (
          <PhoneCodeForm purpose="change" initialPhone={profile.phone_verified ? null : profile.phone} onVerified={phoneVerified} onCancel={() => setEditing(null)} />
        ) : (
          <>
            <p className="text-lg">{profile.phone ? formatPhone(profile.phone) : t('login.noPhone')}</p>
            {profile.phone && (
              <StatusText tone={profile.phone_verified ? 'success' : 'warning'}>
                {t(profile.phone_verified ? 'login.phoneVerified' : 'login.phoneNotVerified')}
              </StatusText>
            )}
            {phoneSaved && <Alert tone="success">{t('login.phoneSaved')}</Alert>}
            <Button variant={isWorker && !profile.phone_verified ? 'primary' : 'secondary'} onClick={() => setEditing('phone')}>
              {t(profile.phone_verified ? 'login.changePhone' : 'login.verifyPhone')}
            </Button>
          </>
        )}
      </div>

      <div className="mt-6 space-y-2 border-t border-sand-200 pt-5">
        <h3 className="font-semibold">{t(isWorker ? 'login.backupEmail' : 'fields.email')}</h3>
        {profile.email && <p className="text-lg break-all">{profile.email}</p>}
        {isWorker && <p className="text-sm text-muted">{t('login.backupEmailHint')}</p>}
        {linkSentTo && (
          <Alert tone="success" title={t('verify.sentTo', { email: linkSentTo })}>
            {t('login.emailLinkNext')}
          </Alert>
        )}
        {editing === 'email' ? (
          <EmailForm
            onCancel={() => setEditing(null)}
            onDone={(email) => {
              setLinkSentTo(email)
              setEditing(null)
            }}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <Button variant="secondary" onClick={() => setEditing('email')}>
              {t(profile.email ? 'login.changeEmail' : 'login.addEmail')}
            </Button>
            {profile.email && !(isWorker && profile.phone_verified) && (
              <TextLink to="/reset-password">
                {t('login.changePassword')}
              </TextLink>
            )}
          </div>
        )}
      </div>
    </Block>
  )
}
