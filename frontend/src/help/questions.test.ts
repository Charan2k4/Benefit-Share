import { describe, expect, it } from 'vitest'
import { completed, questionsFor, readNumber } from '@/help/questions'
import type { Answers } from '@/types/api'

const nothing: Answers = {
  age: null,
  gender: null,
  monthly_income: null,
  family_income: null,
  high_earner: null,
  pays_income_tax: null,
  has_pf_esi: null,
  has_bank_account: null,
  has_eshram: null,
  has_ayushman: null,
  has_ration_card: null,
  has_gas: null,
  lives_in_city: null,
  owns_house: null,
  expecting: null,
  young_daughter: null,
  elder_70: null,
}
const keys = (answers: Partial<Answers>) => questionsFor({ ...nothing, ...answers }).map((question) => question.key)

describe('which questions are asked', () => {
  it('asks everything while nothing is known, each question once', () => {
    expect(new Set(keys({})).size).toBe(17)
    expect(keys({})).toHaveLength(17)
  })

  it.each<[string, Partial<Answers>, keyof Answers]>([
    ['an Ayushman card already answers the question about elders', { has_ayushman: true }, 'elder_70'],
    ['somebody of 72 is an elder', { age: 72 }, 'elder_70'],
    ['a gas connection makes the income of the others unimportant', { has_gas: true }, 'high_earner'],
    ['own earnings above 10,000 answer it', { monthly_income: 10_001 }, 'high_earner'],
    ['men are not asked about a pregnancy', { gender: 'man' }, 'expecting'],
    ['nor are women of 55', { age: 55, gender: 'woman' }, 'expecting'],
    ['the house matters only in a city', { lives_in_city: false }, 'owns_house'],
  ])('%s', (_reason, answers, key) => {
    expect(keys({})).toContain(key)
    expect(keys(answers)).not.toContain(key)
  })

  it('only leaves out questions that come later, so the question on the screen never jumps', () => {
    const all = keys({})
    const changes: [keyof Answers, Partial<Answers>][] = [
      ['age', { age: 72 }],
      ['gender', { gender: 'man' }],
      ['monthly_income', { monthly_income: 50_000 }],
      ['has_ayushman', { has_ayushman: true }],
      ['has_gas', { has_gas: true }],
      ['lives_in_city', { lives_in_city: false }],
    ]
    for (const [key, answers] of changes) {
      const until = all.indexOf(key) + 1
      expect(keys(answers).slice(0, until)).toEqual(all.slice(0, until))
    }
  })
})

describe('answers before saving', () => {
  it('fills in what follows from other answers', () => {
    expect(completed({ ...nothing, age: 72, gender: 'woman', monthly_income: 15_000 })).toMatchObject({ elder_70: true, high_earner: true, expecting: 'no' })
    expect(completed({ ...nothing, gender: 'man' }).expecting).toBe('no')
  })

  it('forgets an old answer to a question that is no longer asked', () => {
    expect(completed({ ...nothing, lives_in_city: false, owns_house: true }).owns_house).toBeNull()
  })

  it('leaves the rest alone', () => {
    const answers = { ...nothing, age: 30, has_gas: false, high_earner: false, young_daughter: true }
    expect(completed(answers)).toEqual(answers)
  })
})

describe('typed numbers', () => {
  it.each([
    ['11,000', 11_000],
    ['₹ 1,00,000', 100_000],
    ['0', 0],
    ['1000000', 1_000_000],
    ['1000001', null],
    ['ten', null],
    ['-5', null],
    ['12.5', null],
    ['', null],
  ])('reads %j as income', (text, value) => expect(readNumber('monthly_income', text)).toBe(value))

  it.each([
    ['14', 14],
    ['13', null],
    ['100', 100],
    ['101', null],
  ])('reads %j as age', (text, value) => expect(readNumber('age', text)).toBe(value))
})
