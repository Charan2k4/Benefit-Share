import { Bus, CircleEllipsis, HandCoins, HeartPulse, House, Landmark, School, ShoppingBasket, Smartphone, Users, Zap, type LucideIcon } from 'lucide-react'
import type { EntryKind, ExpenseCategory, IncomeCategory } from '@/types/api'

/** A picture for every purpose, so that nobody has to read a long list. The most common ones come first. */
const EXPENSES: Record<ExpenseCategory, LucideIcon> = {
  food: ShoppingBasket,
  rent: House,
  travel: Bus,
  school: School,
  health: HeartPulse,
  phone: Smartphone,
  bills: Zap,
  loan: HandCoins,
  family: Users,
  other: CircleEllipsis,
}
const INCOMES: Record<IncomeCategory, LucideIcon> = {
  other_work: HandCoins,
  family: Users,
  government: Landmark,
  other: CircleEllipsis,
}

export type Category = ExpenseCategory | IncomeCategory

export const categoriesOf = (kind: EntryKind) =>
  Object.entries(kind === 'expense' ? EXPENSES : INCOMES).map(([category, Icon]) => ({
    category: category as Category,
    icon: <Icon className="size-6" aria-hidden />,
  }))
