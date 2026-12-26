import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, SectionHeader } from '@/components/ui/Section'
import { SelectField, TextField } from '@/components/ui/Field'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { isSupportedLanguage, languageOptions } from '@/i18n/languages'
import { api } from '@/services/api'
import { useSubmit } from '@/hooks/useSubmit'
import type { Profile } from '@/types/api'
import { accountDetailsSchema, blankToNull, normalizePhone, type AccountDetailsValues } from '@/utils/validation'

/**
 * Name and language, plus a contact number for people who log in with an
 * email. Numbers used for login change only through an SMS code (LoginDetailsCard).
 */
export function AccountDetailsForm({ profile }: { profile: Profile }) {
  const { t } = useI18n()
  const { setProfile } = useAuth()
  const [saved, setSaved] = useState(false)
  const { error, run } = useSubmit()
  const editsPhone = profile.role !== 'worker' && !profile.phone_verified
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
    const updated = await run(() =>
      api.updateAccount({
        full_name: values.fullName,
        preferred_language: values.preferredLanguage,
        ...(editsPhone && { phone: blankToNull(normalizePhone(values.phone)) }),
      }),
    )
    if (!updated) return
    setProfile(updated) // also switches the UI language via LanguageSync
    reset({ fullName: updated.full_name, phone: updated.phone ?? '', preferredLanguage: updated.preferred_language })
    setSaved(true)
  })

  return (
    <Block>
      <SectionHeader title={t('profile.accountTitle')} />
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField label={t('fields.fullName')} autoComplete="name" error={errors.fullName?.message} {...register('fullName')} />
        {editsPhone && (
          <TextField
            label={t('fields.contactPhone')}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            optional
            error={errors.phone?.message}
            {...register('phone')}
          />
        )}
        <SelectField label={t('fields.language')} options={languageOptions} error={errors.preferredLanguage?.message} {...register('preferredLanguage')} />
        {error && <Alert tone="error">{error}</Alert>}
        {saved && <Alert tone="success">{t('profile.saved')}</Alert>}
        <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
          {t('common.save')}
        </Button>
      </form>
    </Block>
  )
}
