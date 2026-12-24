import {
  CircleEllipsis,
  FileText,
  GraduationCap,
  HeartPulse,
  House,
  IdCard,
  Landmark,
  PenLine,
  PiggyBank,
  School,
  ShoppingBasket,
  Umbrella,
  Users,
} from 'lucide-react'
import type { ReactNode } from 'react'
import type { AidPurpose, HelpKind, HelpTime } from '@/types/api'

const icon = 'size-6'

/** What the money is for. */
export const PURPOSES: readonly { purpose: AidPurpose; icon: ReactNode }[] = [
  { purpose: 'health', icon: <HeartPulse className={icon} aria-hidden /> },
  { purpose: 'school', icon: <School className={icon} aria-hidden /> },
  { purpose: 'rent', icon: <House className={icon} aria-hidden /> },
  { purpose: 'family', icon: <Users className={icon} aria-hidden /> },
  { purpose: 'insurance', icon: <Umbrella className={icon} aria-hidden /> },
  { purpose: 'pension', icon: <PiggyBank className={icon} aria-hidden /> },
  { purpose: 'other', icon: <CircleEllipsis className={icon} aria-hidden /> },
]

/** What a volunteer can help with. */
export const HELP_KINDS: readonly { kind: HelpKind; icon: ReactNode }[] = [
  { kind: 'identity_papers', icon: <IdCard className={icon} aria-hidden /> },
  { kind: 'bank', icon: <Landmark className={icon} aria-hidden /> },
  { kind: 'ration_card', icon: <ShoppingBasket className={icon} aria-hidden /> },
  { kind: 'scheme', icon: <FileText className={icon} aria-hidden /> },
  { kind: 'health_papers', icon: <HeartPulse className={icon} aria-hidden /> },
  { kind: 'school_papers', icon: <GraduationCap className={icon} aria-hidden /> },
  { kind: 'letters', icon: <PenLine className={icon} aria-hidden /> },
  { kind: 'other', icon: <CircleEllipsis className={icon} aria-hidden /> },
]

/** Weekdays on the left, the weekend on the right. */
export const HELP_TIMES: readonly HelpTime[] = [
  'weekday_morning',
  'weekend_morning',
  'weekday_afternoon',
  'weekend_afternoon',
  'weekday_evening',
  'weekend_evening',
]
