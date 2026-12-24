import type { HouseholdPreview } from '@/types/api'

/** First word of a full name, for friendly greetings. */
export const firstName = (fullName: string) => fullName.trim().split(/\s+/)[0] ?? fullName

/** What a home is called on screen: its household name, or else the employer's name. */
export const householdName = (household: Pick<HouseholdPreview, 'household_name' | 'employer_name'>) => household.household_name ?? household.employer_name

export const asString = (value: unknown) => (typeof value === 'string' ? value : '')
