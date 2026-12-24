import type { Answers } from '@/types/api'

export interface Question {
  key: keyof Answers
  kind: 'number' | 'yesno' | 'choice'
  options?: readonly string[]
  /** Left out when an earlier answer already decides it. */
  asked?: (answers: Answers) => boolean
}

const yesNo = (key: keyof Answers, asked?: Question['asked']): Question => ({ key, kind: 'yesno', asked })

/** What decides most schemes comes first: somebody who stops early still gets a useful list. */
export const QUESTIONS: readonly Question[] = [
  { key: 'age', kind: 'number' },
  { key: 'gender', kind: 'choice', options: ['woman', 'man', 'other'] },
  { key: 'monthly_income', kind: 'number' },
  yesNo('has_bank_account'),
  yesNo('pays_income_tax'),
  yesNo('has_pf_esi'),
  yesNo('has_eshram'),
  yesNo('has_ration_card'),
  yesNo('has_ayushman'),
  yesNo('elder_70', (a) => a.has_ayushman !== true && !isElder(a)),
  yesNo('has_gas'),
  yesNo('high_earner', (a) => a.has_gas !== true && !earnsMuch(a) && a.gender !== 'man'),
  yesNo('young_daughter'),
  { key: 'expecting', kind: 'choice', options: ['first_child', 'second_child', 'no'], asked: (a) => a.gender !== 'man' && (a.age ?? 0) < 55 },
  yesNo('lives_in_city'),
  yesNo('owns_house', (a) => a.lives_in_city !== false),
  { key: 'family_income', kind: 'choice', options: ['up_to_3_lakh', 'up_to_8_lakh', 'over_8_lakh'] },
]

const isElder = (a: Answers) => (a.age ?? 0) >= 70
const earnsMuch = (a: Answers) => (a.monthly_income ?? 0) > 10_000

/** The questions to ask, given the answers so far. An answer only changes what comes after it. */
export const questionsFor = (answers: Answers) => QUESTIONS.filter((question) => !question.asked || question.asked(answers))

/** Before saving: questions that were left out get the answer that follows from the others. */
export function completed(answers: Answers): Answers {
  const result = { ...answers }
  const asked = new Set(questionsFor(answers).map((question) => question.key))
  for (const { key } of QUESTIONS) if (!asked.has(key)) result[key] = null
  if (isElder(answers)) result.elder_70 = true
  if (earnsMuch(answers)) result.high_earner = true
  if (answers.gender === 'man' || (answers.age ?? 0) >= 55) result.expecting = 'no'
  return result
}

const LIMITS = { age: [14, 100], monthly_income: [0, 1_000_000] } as const

/** "11,000" -> 11000. Null: not a number, or out of range. Empty text means "skip". */
export function readNumber(key: keyof typeof LIMITS, text: string): number | null {
  const digits = text.replace(/[₹,\s]/g, '')
  if (!/^\d{1,7}$/.test(digits)) return null
  const value = Number(digits)
  const [least, most] = LIMITS[key]
  return value >= least && value <= most ? value : null
}
