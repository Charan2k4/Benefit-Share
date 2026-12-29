import type { TranslationKey } from './en'
import { common } from './hi/common'
import { auth } from './hi/auth'
import { home } from './hi/home'
import { work } from './hi/work'
import { money } from './hi/money'
import { society } from './hi/society'
import { agency } from './hi/agency'
import { workdays } from './hi/workdays'
import { schemes } from './hi/schemes'
import { plan } from './hi/plan'
import { support } from './hi/support'
import { account } from './hi/account'
import { records } from './hi/records'
import { operator } from './hi/operator'
import { office } from './hi/office'

/**
 * Hindi strings. Typed as a complete record: TypeScript reports any key that is
 * missing here. Please have a native speaker review before production use.
 */
export const hi: Record<TranslationKey, string> = { ...common, ...auth, ...home, ...work, ...money, ...society, ...agency, ...workdays, ...schemes, ...plan, ...support, ...account, ...records, ...operator, ...office }
