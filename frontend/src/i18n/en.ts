/**
 * English strings: the source of truth for translation keys, one file per area.
 * Write short, everyday sentences: many users read in a second language, and
 * many are not used to office words.
 */
import { common } from './en/common'
import { auth } from './en/auth'
import { home } from './en/home'
import { work } from './en/work'
import { money } from './en/money'
import { society } from './en/society'
import { agency } from './en/agency'
import { workdays } from './en/workdays'
import { schemes } from './en/schemes'
import { plan } from './en/plan'
import { support } from './en/support'
import { account } from './en/account'
import { records } from './en/records'
import { office } from './en/office'
import { operator } from './en/operator'

export const en = { ...common, ...auth, ...home, ...work, ...money, ...society, ...agency, ...workdays, ...schemes, ...plan, ...support, ...account, ...records, ...office, ...operator } as const

export type TranslationKey = keyof typeof en
