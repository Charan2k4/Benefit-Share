import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { ChoiceButton } from '@/components/ui/ChoiceLink'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { FirstResult } from '@/help/FirstResult'
import { completed, FIRST_RESULT_AFTER, firstUnanswered, progressOf, questionsFor, readNumber, type Question } from '@/help/questions'
import { useAsync } from '@/hooks/useAsync'
import type { TranslationKey } from '@/i18n'
import { api } from '@/services/api'
import type { ApiError } from '@/services/apiClient'
import type { Answers, Eligibility } from '@/types/api'
import { drafts } from '@/utils/drafts'

const SCHEMES = '/worker/help/schemes'
/** Only which question was open. The answers themselves are kept on the server. */
const PLACE = 'questions'

interface Place {
  key: string
  /** These are the very first answers, so a first result comes early. */
  first: boolean
}

/** Where to start: the question that was open before a refresh, the first open one ("more"), or the beginning. */
function startIndex(saved: Eligibility, more: boolean): number {
  const questions = questionsFor(saved.answers)
  const open = drafts.read<Place>(PLACE)
  const place = questions.findIndex((question) => question.key === open?.key)
  if (place >= 0) return place
  return more ? firstUnanswered(saved.answers) : 0
}

/** One question on the screen at a time. Tapping an answer opens the next question. */
function Questions({ saved, more }: { saved: Eligibility; more: boolean }) {
  const { t, tMaybe, tError } = useI18n()
  const navigate = useNavigate()
  const [answers, setAnswers] = useState<Answers>(saved.answers)
  const [index, setIndex] = useState(() => startIndex(saved, more))
  const [firstTime] = useState(() => !saved.answered_at || Boolean(drafts.read<Place>(PLACE)?.first))
  const [firstResult, setFirstResult] = useState(false)
  const questions = questionsFor(answers)
  const question = questions[index]

  /** An income that was never entered starts with the salaries agreed in the app. It counts only after "Next". */
  const written = (shown: Question | undefined, all: Answers) => {
    if (shown?.kind !== 'number') return ''
    const suggestion = shown.key === 'monthly_income' ? saved.income_in_app : null
    return String(all[shown.key] ?? suggestion ?? '')
  }
  const [text, setText] = useState(() => written(question, answers))
  const [invalid, setInvalid] = useState<string>()
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)
  const saving = useRef<Promise<boolean>>(Promise.resolve(true))

  // Screen readers continue with the new question.
  useEffect(() => {
    if (moved.current) heading.current?.focus()
  }, [index])

  /** One after the other, so that an older answer never arrives last. Resolves to false when it did not work. */
  const save = (all: Answers): Promise<boolean> => {
    saving.current = saving.current.then(() =>
      api.saveAnswers(completed(all)).then(
        () => (setProblem(null), true),
        (error: ApiError) => (setProblem(error), false),
      ),
    )
    return saving.current
  }
  const show = (next: number, withAnswers: Answers) => {
    moved.current = true
    const question = questionsFor(withAnswers)[next]
    drafts.save(PLACE, { key: question.key, first: firstTime } satisfies Place)
    setInvalid(undefined)
    setText(written(question, withAnswers))
    setIndex(next)
  }
  /** Leaves the questions only after everything is saved. */
  const finish = async (saved: Promise<boolean>) => {
    setBusy(true)
    const worked = await saved
    setBusy(false)
    if (!worked) return
    drafts.clear(PLACE)
    navigate(SCHEMES)
  }
  const answer = async (value: Answers[keyof Answers]) => {
    const all = { ...answers, [question.key]: value }
    setAnswers(all)
    const done = save(all)
    if (index + 1 >= questionsFor(all).length) return finish(done)
    // The first time, a result comes early. Whoever wants to, goes on.
    if (index + 1 === FIRST_RESULT_AFTER && firstTime) {
      setBusy(true)
      const worked = await done
      setBusy(false)
      if (worked) setFirstResult(true)
    }
    show(index + 1, all)
  }
  /** The typed number, null when it is left empty, or undefined when it cannot be right. */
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
    if (value !== undefined) void answer(value)
  }

  /** "Save and see the schemes": a number that was typed but not sent yet counts as well. */
  const finishNow = () => {
    if (text === written(question, answers)) return finish(problem ? save(answers) : saving.current)
    const value = typed()
    if (value === undefined) return
    const all = { ...answers, [question.key]: value }
    setAnswers(all)
    return finish(save(all))
  }

  if (firstResult) {
    return <FirstResult answered={progressOf(answers).answered} left={questions.length - FIRST_RESULT_AFTER} onContinue={() => setFirstResult(false)} onFinish={() => void finish(saving.current)} />
  }

  const current = answers[question.key]
  const hint = tMaybe(`questions.${question.key}.hint`, '')
  const why = question.sensitive ? t('questions.why') : ''
  const options: { value: boolean | string; label: string }[] =
    question.kind === 'yesno'
      ? [
          { value: true, label: t('common.yes') },
          { value: false, label: t('common.no') },
        ]
      : (question.options ?? []).map((value) => ({ value, label: t(`questions.${question.key}.${value}` as TranslationKey) }))

  return (
    <div className="max-w-xl space-y-5">
      <PageTitle title={t('questions.title')} backTo={SCHEMES} onBack={index > 0 ? () => show(index - 1, answers) : undefined} />
      <div className="space-y-4">
        <div>
          <p className="text-sm text-muted">{t('questions.progress', { number: index + 1, total: questions.length })}</p>
          <div className="mt-1 h-1.5 rounded bg-sand-200" aria-hidden>
            <div className="h-full rounded bg-brand-700" style={{ width: `${((index + 1) / questions.length) * 100}%` }} />
          </div>
          <h2 ref={heading} tabIndex={-1} className="mt-4 text-xl font-semibold outline-none">
            {t(`questions.${question.key}` as TranslationKey)}
          </h2>
          {hint && question.kind !== 'number' && <p className="mt-1">{hint}</p>}
          {why && <p className="mt-1 text-sm text-muted">{why}</p>}
        </div>

        {question.kind === 'number' ? (
          <form key={question.key} onSubmit={submitNumber} noValidate className="space-y-4">
            <TextField label={hint} inputMode="numeric" autoComplete="off" maxLength={11} value={text} onChange={(event) => setText(event.target.value)} error={invalid} />
            <Button type="submit" size="lg" className="w-full sm:w-auto" loading={busy}>
              {t('questions.next')}
            </Button>
            <ChoiceButton title={t('questions.notSure')} disabled={busy} onClick={() => void answer(null)} />
          </form>
        ) : (
          <div>
            {options.map((option) => (
              <ChoiceButton key={String(option.value)} title={option.label} chosen={current === option.value} disabled={busy} onClick={() => void answer(option.value as Answers[keyof Answers])} />
            ))}
            <ChoiceButton title={t('questions.notSure')} disabled={busy} onClick={() => void answer(null)} />
          </div>
        )}
        {problem && (
          <Alert tone="error" title={t('questions.notSaved')}>
            {tError(problem)}
          </Alert>
        )}
      </div>

      <div className="flex flex-col items-start gap-1">
        {(index >= FIRST_RESULT_AFTER || saved.answered_at) && (
          <Button variant="ghost" className="-ml-5" onClick={() => void finishNow()} disabled={busy}>
            {t('questions.finish')}
          </Button>
        )}
        {saved.answered_at && (
          <ConfirmAction
            flush
            label={t('questions.delete')}
            action={api.deleteAnswers}
            onDone={() => {
              drafts.clear(PLACE)
              navigate(SCHEMES)
            }}
          />
        )}
      </div>
    </div>
  )
}

/** Worker: short questions that find government schemes. Every question can be skipped. */
export function QuestionsPage() {
  const [params] = useSearchParams()
  const { data, error, loading, reload } = useAsync(api.eligibility)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  return <Questions saved={data} more={params.has('more')} />
}
