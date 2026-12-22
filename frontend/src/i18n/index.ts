import { en, type TranslationKey } from './en'
import { hi } from './hi'
import type { LanguageCode } from './languages'

export type { TranslationKey }

export const dictionaries: Record<LanguageCode, Partial<Record<TranslationKey, string>>> = { en, hi }
