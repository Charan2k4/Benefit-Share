import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft, BriefcaseBusiness, Home } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { SelectField, TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import { languageOptions } from '@/i18n/languages'
import { AuthLayout } from '@/layouts/AuthLayout'
import { AuthServiceError, signUp } from '@/services/authService'
import type { PublicRole } from '@/types/api'
import { blankToNull, normalizePhone, registerSchema, type RegisterValues } from '@/utils/validation'

function RoleChoice({ to, icon, title, description }: { to: string; icon: ReactNode; title: string; description: string }) {
  return (
    <Link
      to={to}
      className="flex items-center gap-4 rounded-2xl border-2 border-sand-200 bg-white p-5 shadow-sm transition-colors hover:border-brand-500 hover:bg-brand-50"
    >
      <span className="rounded-xl bg-brand-100 p-3 text-brand-800">{icon}</span>
      <span>
        <span className="block text-lg font-bold text-ink">{title}</span>
        <span className="block text-sm text-muted">{description}</span>
      </span>
    </Link>
  )
}

export function RegisterPage() {
  const { t, language } = useI18n()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const as = params.get('as')
  const accountType: PublicRole | null = as === 'worker' || as === 'employer' ? as : null
  const [error, setError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { preferredLanguage: language, phone: '' },
  })

  // Step 1: choose the account type. Society administrators are invited, so
  // they are intentionally not offered here.
  if (!accountType) {
    return (
      <AuthLayout
        title={t('register.chooseTitle')}
        subtitle={t('register.chooseSubtitle')}
        footer={
          <>
            {t('auth.haveAccount')}{' '}
            <Link to="/login" className="font-semibold text-brand-700 hover:underline">
              {t('auth.login')}
            </Link>
          </>
        }
      >
        <div className="space-y-4">
          <RoleChoice to="/register?as=worker" icon={<BriefcaseBusiness className="size-7" aria-hidden />} title={t('register.asWorker')} description={t('register.asWorkerHint')} />
          <RoleChoice to="/register?as=employer" icon={<Home className="size-7" aria-hidden />} title={t('register.asEmployer')} description={t('register.asEmployerHint')} />
          <p className="pt-2 text-sm text-muted">{t('register.societyNote')}</p>
        </div>
      </AuthLayout>
    )
  }

  const onSubmit = handleSubmit(async (values) => {
    setError(null)
    try {
      await signUp({
        email: values.email,
        password: values.password,
        fullName: values.fullName,
        phone: blankToNull(normalizePhone(values.phone)),
        preferredLanguage: values.preferredLanguage,
        requestedAccountType: accountType,
      })
      navigate('/verify-email', { state: { email: values.email } })
    } catch (err) {
      setError(t(`authErrors.${err instanceof AuthServiceError ? err.code : 'unknown'}`))
    }
  })

  return (
    <AuthLayout title={accountType === 'worker' ? t('register.workerTitle') : t('register.employerTitle')} subtitle={t('register.formSubtitle')}>
      <Link to="/register" className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">
        <ArrowLeft className="size-4" aria-hidden />
        {t('register.changeType')}
      </Link>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <TextField label={t('fields.fullName')} autoComplete="name" error={errors.fullName?.message} {...register('fullName')} />
        <TextField label={t('fields.email')} type="email" autoComplete="email" inputMode="email" error={errors.email?.message} {...register('email')} />
        <TextField label={t('fields.phone')} type="tel" inputMode="tel" autoComplete="tel" optional error={errors.phone?.message} {...register('phone')} />
        <SelectField label={t('fields.language')} options={languageOptions} error={errors.preferredLanguage?.message} {...register('preferredLanguage')} />
        <TextField label={t('fields.password')} type="password" autoComplete="new-password" hint={t('fields.passwordHint')} error={errors.password?.message} {...register('password')} />
        <TextField label={t('fields.confirmPassword')} type="password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register('confirmPassword')} />
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          {t('auth.createAccount')}
        </Button>
      </form>
    </AuthLayout>
  )
}
