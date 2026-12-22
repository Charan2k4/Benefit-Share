/**
 * Form validation rules. They mirror the backend rules in
 * backend/app/schemas/common.py; the backend re-validates everything.
 * Messages are translation keys (see src/i18n).
 */
import { z } from 'zod'
import { SUPPORTED_LANGUAGES } from '@/i18n/languages'

const PHONE_PATTERN = /^\+?[0-9]{10,15}$/

export const normalizePhone = (value: string) => value.replace(/[\s\-()]/g, '')

export const fullNameSchema = z
  .string()
  .trim()
  .min(2, 'validation.nameLength')
  .max(100, 'validation.nameLength')

export const emailSchema = z.string().trim().toLowerCase().min(1, 'validation.emailRequired').max(320).email('validation.emailInvalid')

export const phoneSchema = z
  .string()
  .trim()
  .refine((value) => value === '' || PHONE_PATTERN.test(normalizePhone(value)), 'validation.phoneInvalid')

export const passwordSchema = z
  .string()
  .min(8, 'validation.passwordLength')
  .max(72, 'validation.passwordLength')
  .regex(/[A-Za-z]/, 'validation.passwordLetterNumber')
  .regex(/[0-9]/, 'validation.passwordLetterNumber')

export const languageSchema = z.enum(SUPPORTED_LANGUAGES.map((l) => l.code) as [string, ...string[]])

export const accountDetailsSchema = z.object({
  fullName: fullNameSchema,
  phone: phoneSchema,
  preferredLanguage: languageSchema,
})
export type AccountDetailsValues = z.infer<typeof accountDetailsSchema>

const withPasswordConfirmation = <T extends z.ZodRawShape>(shape: T) =>
  z
    .object({ ...shape, password: passwordSchema, confirmPassword: z.string() })
    .refine((values) => values.password === values.confirmPassword, {
      path: ['confirmPassword'],
      message: 'validation.passwordMismatch',
    })

export const registerSchema = withPasswordConfirmation({
  fullName: fullNameSchema,
  email: emailSchema,
  phone: phoneSchema,
  preferredLanguage: languageSchema,
})
export type RegisterValues = z.infer<typeof registerSchema>

export const societyAdminRegisterSchema = withPasswordConfirmation({
  fullName: fullNameSchema,
  phone: phoneSchema,
  preferredLanguage: languageSchema,
})
export type SocietyAdminRegisterValues = z.infer<typeof societyAdminRegisterSchema>

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'validation.passwordRequired'),
})
export type LoginValues = z.infer<typeof loginSchema>

const optionalText = (max: number) => z.string().trim().max(max, 'validation.tooLong')

export const workerDetailsSchema = z.object({
  generalLocation: optionalText(120),
  profileInformation: optionalText(1000),
})
export type WorkerDetailsValues = z.infer<typeof workerDetailsSchema>

export const householdSchema = z.object({
  householdName: z
    .string()
    .trim()
    .refine((v) => v === '' || (v.length >= 2 && v.length <= 100), 'validation.householdName'),
  householdSize: z
    .string()
    .trim()
    .refine((v) => v === '' || (/^\d{1,2}$/.test(v) && Number(v) >= 1 && Number(v) <= 50), 'validation.householdSize'),
  householdAddress: optionalText(300),
  societyId: z.string(),
  additionalInformation: optionalText(1000),
})
export type HouseholdValues = z.infer<typeof householdSchema>

const requiredText = (max: number) => z.string().trim().min(2, 'validation.required').max(max, 'validation.tooLong')

export const societyDetailsSchema = z.object({
  societyName: requiredText(150),
  address: requiredText(300),
  city: requiredText(100),
  state: requiredText(100),
})
export type SocietyDetailsValues = z.infer<typeof societyDetailsSchema>

export const inviteSchema = z.object({ email: emailSchema })

/** Empty strings become null for optional API fields. */
export const blankToNull = (value: string) => (value.trim() === '' ? null : value.trim())
