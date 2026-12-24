/**
 * Form validation rules. They mirror the backend rules in
 * backend/app/schemas/common.py; the backend re-validates everything.
 * Messages are translation keys (see src/i18n).
 */
import { z } from 'zod'
import { SUPPORTED_LANGUAGES } from '@/i18n/languages'

const PHONE_PATTERN = /^\+?[0-9]{10,15}$/

export const normalizePhone = (value: string) => value.replace(/[\s\-().]/g, '')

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

const samePasswords = {
  path: ['confirmPassword'],
  message: 'validation.passwordMismatch',
}

/** Accounts with an email: employers, societies and staffing agencies. */
export const registerSchema = z
  .object({ fullName: fullNameSchema, email: emailSchema, password: passwordSchema, confirmPassword: z.string() })
  .refine((values) => values.password === values.confirmPassword, samePasswords)
export type RegisterValues = z.infer<typeof registerSchema>

export const newPasswordSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string() })
  .refine((values) => values.password === values.confirmPassword, samePasswords)
export type NewPasswordValues = z.infer<typeof newPasswordSchema>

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
  societyUnit: optionalText(40),
  additionalInformation: optionalText(1000),
})
export type HouseholdValues = z.infer<typeof householdSchema>

const requiredText = (max: number) => z.string().trim().min(2, 'validation.required').max(max, 'validation.tooLong')

/** Name of the person, plus the few details a new worker can add. */
export const workerOnboardingSchema = z.object({
  fullName: fullNameSchema,
  generalLocation: optionalText(120),
  profileInformation: optionalText(1000),
})
export type WorkerOnboardingValues = z.infer<typeof workerOnboardingSchema>

const GST_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/

const requiredPhone = z.string().trim().min(1, 'validation.required').refine((v) => PHONE_PATTERN.test(normalizePhone(v)), 'validation.phoneInvalid')

const agencyFields = {
  companyName: requiredText(150),
  contactPerson: fullNameSchema,
  contactPhone: requiredPhone,
  city: requiredText(100),
  /** Written as one line: "Madhapur, Kondapur". */
  serviceAreas: optionalText(1000),
  gstNumber: z
    .string()
    .trim()
    .refine((v) => v === '' || GST_PATTERN.test(v.replace(/\s/g, '').toUpperCase()), 'validation.gst'),
}
export const agencyDetailsSchema = z.object(agencyFields)
export type AgencyDetailsValues = z.infer<typeof agencyDetailsSchema>

export const agencyApplicationSchema = z.object({ ...agencyFields, message: optionalText(500) })
export type AgencyApplicationValues = z.infer<typeof agencyApplicationSchema>

export const societyApplicationSchema = z.object({
  contactPerson: fullNameSchema,
  contactPhone: requiredPhone,
  societyName: requiredText(150),
  address: requiredText(300),
  city: requiredText(100),
  state: requiredText(100),
  message: optionalText(500),
})
export type SocietyApplicationValues = z.infer<typeof societyApplicationSchema>

/** "Madhapur, Kondapur" -> ["Madhapur", "Kondapur"], without empty parts. */
export const splitList = (value: string) =>
  value
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean)

export const societyDetailsSchema = z.object({
  societyName: requiredText(150),
  address: requiredText(300),
  city: requiredText(100),
  state: requiredText(100),
})
export type SocietyDetailsValues = z.infer<typeof societyDetailsSchema>

/** Forms with only an email: invitations, password reset, login link. */
export const emailOnlySchema = z.object({ email: emailSchema })
export type EmailOnlyValues = z.infer<typeof emailOnlySchema>

/** Empty strings become null for optional API fields. */
export const blankToNull = (value: string) => (value.trim() === '' ? null : value.trim())
