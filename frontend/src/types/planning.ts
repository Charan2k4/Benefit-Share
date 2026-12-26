/** The worker's money plan (backend/app/schemas/planning.py). Private to the worker. */

export type ExpenseCategory = 'rent' | 'food' | 'school' | 'health' | 'travel' | 'phone' | 'bills' | 'loan' | 'family' | 'other'
export type IncomeCategory = 'other_work' | 'family' | 'government' | 'other'
export type EntryKind = 'expense' | 'income'

export interface MoneyEntryValues {
  kind: EntryKind
  category: ExpenseCategory | IncomeCategory
  amount: string
  entry_date: string
  note: string | null
}

export interface MoneyEntry extends MoneyEntryValues {
  id: string
}

export interface TrendMonth {
  month: string
  income: string
  expenses: string
}

export interface SavingsGoal {
  id: string
  name: string
  target_amount: string
  target_date: string | null
  saved: string
  reached: boolean
}

export interface SavingsEntry {
  id: string
  goal_id: string | null
  /** Less than zero: taken out. */
  amount: string
  entry_date: string
  created_at: string
}

export interface Savings {
  total: string
  without_goal: string
  goals: SavingsGoal[]
  /** The newest ones. */
  entries: SavingsEntry[]
}

export interface MoneyPlan {
  month: string
  income: {
    /** Counted on the day it was paid, unlike the Earnings page. */
    households: { employment_id: string; name: string; amount: string }[]
    /** Voluntary help from households, apart from the salary. */
    help: string
    other: string
    total: string
    /** Recorded by a household, but not confirmed by the worker yet. Not counted. */
    waiting: string
    /** The part of payments the worker does not agree with. Not counted. */
    disputed: string
  }
  expenses: { categories: { category: ExpenseCategory; amount: string }[]; total: string }
  left: string
  /** Savings of this month. Less than zero: more was taken out. */
  put_aside: string
  entries: MoneyEntry[]
  /** Six months, oldest first. */
  trend: TrendMonth[]
  savings: Savings
  suggestions: { code: string; params: Record<string, string> }[]
}
