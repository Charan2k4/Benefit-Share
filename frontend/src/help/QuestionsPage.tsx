import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { ChoiceButton } from '@/components/ui/ChoiceLink'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { completed, questionsFor, readNumber, type Question } from '@/help/questions'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import type { TranslationKey } from '@/i18n'
import { api } from '@/services/api'
import type { Answers, Eligibility } from '@/types/api'

const SCHEMES = '/worker/help/schemes'

const written = (question: Question | undefined, answers: Answers) => (question?.kind === 'number' ? String(answers[question.key] ?? '') : '')

/** One question on the screen at a time. Tapping an answer opens the next question. */
function Questions({ saved }: { saved: Eligibility }) {
  const { t, tMaybe } = useI18n()
  const navigate = useNavigate()
  // The first time, the income starts with the salaries agreed in the app.
  const [answers, setAnswers] = useState<Answers>(saved.answered_at ? saved.answers : { ...saved.answers, monthly_income: saved.income_in_app })
  const [index, setIndex] = useState(0)
  const questions = questionsFor(answers)
  const question = questions[index]
  const [text, setText] = useState(written(question, answers))
  const [invalid, setInvalid] = useState<string>()
  const { busy, error, run } = useSubmit()
  const heading = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)

  // Screen readers continue with the new question.
  useEffect(() => {
    if (moved.current) heading.current?.focus()
  }, [index])

  const show = (next: number, withAnswers: Answers) => {
    moved.current = true
    setInvalid(undefined)
    setText(written(questionsFor(withAnswers)[next], withAnswers))
    setIndex(next)
  }
  const save = async (all: Answers) => {
    if (await run(() => api.saveAnswers(completed(all)))) navigate(SCHEMES)
  }
  const answer = (value: Answers[keyof Answers]) => {
    const all = { ...answers, [question.key]: value }
    setAnswers(all)
    if (index + 1 < questionsFor(all).length) show(index + 1, all)
    else void save(all)
  }
  /** The typed number, or undefined when it cannot be right. */
  const typed = (): number | null | undefined => {
    if (question.key !== 'age' && question.key !== 'monthly_income') return undefined
    if (text.trim() === '') return null
    const value = readNumber(question.key, text)
    if (value !== null) return value
    setInvalid(t(question.key === 'age' ? 'questions.badAge' : 'questions.badNumber'))
    return undefined
  }
  const submitNumber = (event: FormEvent) => {
    event.preventDefault()
    const value = typed()
    if (value !== undefined) answer(value)
  }
  const finish = () => {
    if (question.kind !== 'number') return void save(answers)
    const value = typed()
    if (value !== undefined) void save({ ...answers, [question.key]: value })
  }

  const current = answers[question.key]
  const hint = tMaybe(`questions.${question.key}.hint`, '')
  const options: { value: boolean | string | null; label: string }[] =
    question.kind === 'yesno'
      ? [
          { value: true, label: t('common.yes') },
          { value: false, label: t('common.no') },
        ]
      : (question.options ?? []).map((value) => ({ value, label: t(`questions.${question.key}.${value}` as TranslationKey) }))

  return (
    <div className="max-w-xl space-y-6">
      <PageTitle title={t('questions.title')} backTo={SCHEMES} onBack={index > 0 ? () => show(index - 1, answers) : undefined} />
      <div className="space-y-5">
        <div>
          <p className="text-sm text-muted">{t('questions.progress', { number: index + 1, total: questions.length })}</p>
          <h2 ref={heading} tabIndex={-1} className="mt-1 text-2xl font-semibold outline-none">
            {t(`questions.${question.key}` as TranslationKey)}
          </h2>
          {hint && question.kind !== 'number' && <p className="mt-1 text-muted">{hint}</p>}
        </div>

        {question.kind === 'number' ? (
          <form key={question.key} onSubmit={submitNumber} noValidate className="space-y-4">
            <TextField label={hint} inputMode="numeric" autoComplete="off" maxLength={11} value={text} onChange={(event) => setText(event.target.value)} error={invalid} className="min-h-14 text-xl" />
            <Button type="submit" size="lg" className="w-full" loading={busy}>
              {t('questions.next')}
            </Button>
          </form>
        ) : (
          <div className="space-y-3">
            {options.map((option) => (
              <ChoiceButton key={String(option.value)} title={option.label} chosen={current === option.value} disabled={busy} onClick={() => answer(option.value as Answers[keyof Answers])} />
            ))}
          </div>
        )}
        <Button variant="secondary" size="lg" className="w-full" onClick={(event) => event.detail < 2 && answer(null)} disabled={busy}>
          {t('questions.notSure')}
        </Button>
        {error && <Alert tone="error">{error}</Alert>}
      </div>

      <div className="flex flex-col items-start gap-1 border-t border-sand-200 pt-4">
        {(index > 0 || saved.answered_at) && (
          <Button variant="ghost" className="-ml-5" onClick={finish} disabled={busy}>
            {t('questions.finish')}
          </Button>
        )}
        {saved.answered_at && <ConfirmAction flush label={t('questions.delete')} action={api.deleteAnswers} onDone={() => navigate(SCHEMES)} />}
      </div>
    </div>
  )
}

/** Worker: short questions that find government schemes. Every question can be skipped. */
export function QuestionsPage() {
  const { data, error, loading, reload } = useAsync(api.eligibility)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  return <Questions saved={data} />
}
