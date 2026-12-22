import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Card, SectionHeader } from '@/components/ui/Card'
import { SelectField, TextField } from '@/components/ui/Field'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { isSupportedLanguage, languageOptions } from '@/i18n/languages'
import { api } from '@/services/api'
import { ApiError } from '@/services/apiClient'
import type { Profile } from '@/types/api'
import { accountDetailsSchema, blankToNull, normalizePhone, type AccountDetailsValues } from '@/utils/validation'
import { UserRound } from 'lucide-react'

/** Name, phone and language: the fields every role may edit about themselves. */
export function AccountDetailsForm({ profile }: { profile: Profile }) {
  const { t } = useI18n()
  const { setProfile } = useAuth()
  const [saved, setSaved] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
    reset,
  } = useForm<AccountDetailsValues>({
    resolver: zodResolver(accountDetailsSchema),
    defaultValues: {
      fullName: profile.full_name,
      phone: profile.phone ?? '',
      preferredLanguage: isSupportedLanguage(profile.preferred_language) ? profile.preferred_language : 'en',
    },
  })

  const onSubmit = handleSubmit(async (values) => {
    setSaved(false)
    setServerError(null)
    try {
      const updated = await api.updateAccount({
        full_name: values.fullName,
        phone: blankToNull(normalizePhone(values.phone)),
        preferred_language: values.preferredLanguage,
      })
      setProfile(updated) // also switches the UI language via LanguageSync
      reset({ fullName: updated.full_name, phone: updated.phone ?? '', preferredLanguage: updated.preferred_language })
      setSaved(true)
    } catch (error) {
      setServerError(error instanceof ApiError ? error.message : t('errors.generic'))
    }
  })

  return (
    <Card>
      <SectionHeader title={t('profile.accountTitle')} description={t('profile.accountDescription')} icon={<UserRound className="size-5" aria-hidden />} />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField label={t('fields.email')} value={profile.email} disabled hint={t('profile.emailHint')} readOnly />
        <TextField label={t('fields.fullName')} autoComplete="name" error={errors.fullName?.message} {...register('fullName')} />
        <TextField
          label={t('fields.phone')}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          optional
          error={errors.phone?.message}
          {...register('phone')}
        />
        <SelectField label={t('fields.language')} options={languageOptions} error={errors.preferredLanguage?.message} {...register('preferredLanguage')} />
        {serverError && <Alert tone="error">{serverError}</Alert>}
        {saved && <Alert tone="success">{t('profile.saved')}</Alert>}
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          {t('common.save')}
        </Button>
      </form>
    </Card>
  )
}
