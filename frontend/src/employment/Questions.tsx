/** "Something is not right": the worker asks, the household corrects the detail or explains it. */
import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Choices } from '@/components/ui/Choices'
import { Disclosure } from '@/components/ui/Disclosure'
import { TextAreaField, TextField } from '@/components/ui/Field'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { RowList } from '@/components/ui/Section'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import type { JobProps } from '@/employment/WorkDetails'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { QuestionTopic, WorkQuestion } from '@/types/api'
import { formatDate, formatMoney, parseAmount } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

const TOPICS: QuestionTopic[] = ['salary', 'work', 'working_times', 'start_date', 'payment_day', 'household', 'other']
const WITH_VALUE = { salary: 'salary', start_date: 'date', end_date: 'date', work: 'work', payment_day: 'payment_day' } as const
/** For these the household can take over the suggested value with one tap. */
const CAN_USE: QuestionTopic[] = ['start_date', 'end_date', 'work', 'payment_day']

const hasValue = (topic: QuestionTopic): topic is keyof typeof WITH_VALUE => topic in WITH_VALUE

/** The suggested value as people write it. */
function useSuggestedText() {
  const { t, language } = useI18n()
  return (question: WorkQuestion) => {
    const value = question.suggested_value
    if (!value) return null
    if (question.topic === 'salary') return formatMoney(value, language)
    if (question.topic === 'start_date' || question.topic === 'end_date') return formatDate(value, language)
    if (question.topic === 'payment_day') return t('employment.paymentDayValue', { day: value })
    return value
  }
}

export function AskForm({ employment, onChanged, onClose, topic: fixed }: JobProps & { onClose: () => void; topic?: QuestionTopic }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [topic, setTopic] = useState<QuestionTopic | null>(fixed ?? null)
  const [value, setValue] = useState('')
  const [message, setMessage] = useState('')
  const [problem, setProblem] = useState<string>()
  const topics = employment.status === 'ended' ? (['end_date', ...TOPICS] as QuestionTopic[]) : TOPICS

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!topic) return
    const typed = blankToNull(value)
    const suggested = typed && topic === 'salary' ? parseAmount(typed) : typed
    if (typed && !suggested) return setProblem(t('salary.invalidAmount'))
    if (topic === 'payment_day' && suggested && !(Number.isInteger(Number(suggested)) && Number(suggested) >= 1 && Number(suggested) <= 31)) {
      return setProblem(t('employment.paymentDayInvalid'))
    }
    if (!suggested && !blankToNull(message)) return setProblem(t('question.empty'))
    setProblem(undefined)
    if (await run(() => api.askAboutDetail(employment.id, { topic, message: blankToNull(message), suggested_value: suggested }))) {
      onClose()
      onChanged()
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <p className="text-muted">{t('question.askHint')}</p>
      {!fixed && (
        <Choices
          label={t('question.what')}
          options={topics.map((item) => ({ value: item, label: t(`question.topic.${item}`) }))}
          value={topic}
          onChange={(next) => {
            setTopic(next)
            setValue('')
            setProblem(undefined)
          }}
          twoColumns
        />
      )}
      {topic && (
        <>
          {hasValue(topic) && (
            <TextField
              label={t(`question.correct.${WITH_VALUE[topic]}`)}
              optional
              type={WITH_VALUE[topic] === 'date' ? 'date' : 'text'}
              inputMode={topic === 'salary' ? 'decimal' : topic === 'payment_day' ? 'numeric' : undefined}
              maxLength={300}
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          )}
          <TextAreaField label={t('question.message')} optional={hasValue(topic)} rows={2} maxLength={500} value={message} onChange={(event) => setMessage(event.target.value)} />
        </>
      )}
      {problem && <Alert tone="error">{problem}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy} disabled={!topic}>
          {t('question.send')}
        </Button>
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

function OpenQuestion({ question, employment, onChanged }: JobProps & { question: WorkQuestion }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [answering, setAnswering] = useState<null | 'corrected' | 'kept'>(null)
  const suggestedText = useSuggestedText()
  const isWorker = employment.viewer_role === 'worker'
  const topic = t(`question.topic.${question.topic}`)
  const suggested = suggestedText(question)
  const canUse = question.suggested_value !== null && CAN_USE.includes(question.topic)

  const answer = async (result: 'corrected' | 'kept', useSuggestion: boolean, text: string | null) => {
    if (await run(() => api.answerQuestion(employment.id, question.id, { result, use_suggestion: useSuggestion, answer: text }))) onChanged()
  }
  const withdraw = async () => {
    if (await run(() => api.withdrawQuestion(employment.id, question.id))) onChanged()
  }

  return (
    <div className="space-y-3 rounded-lg border border-terracotta-500 bg-white p-4">
      <h2 className="text-lg font-semibold">{t(isWorker ? 'question.mineOpen' : 'question.theirsOpen', { topic })}</h2>
      {suggested && <p className="font-medium">{t('question.suggested', { value: suggested })}</p>}
      {question.message && <p>“{question.message}”</p>}
      {error && answering === null && <Alert tone="error">{error}</Alert>}
      {isWorker ? (
        <>
          <StatusText>{t('question.waiting')}</StatusText>
          <Button variant="secondary" onClick={() => void withdraw()} loading={busy}>
            {t('question.withdraw')}
          </Button>
        </>
      ) : answering ? (
        <ReasonForm
          label={t(answering === 'kept' ? 'question.whyKeep' : 'question.answer')}
          explain={answering === 'corrected' ? t('question.correctedHint') : undefined}
          button={t('salary.sendDispute')}
          required={answering === 'kept'}
          busy={busy}
          error={error}
          onSubmit={(text) => void answer(answering, false, text)}
          onCancel={() => setAnswering(null)}
        />
      ) : (
        <div className="flex flex-wrap gap-3">
          {canUse ? (
            <Button onClick={() => void answer('corrected', true, null)} loading={busy}>
              {t('question.use')}
            </Button>
          ) : (
            <Button onClick={() => setAnswering('corrected')}>{t('question.corrected')}</Button>
          )}
          <Button variant="secondary" onClick={() => setAnswering('kept')} disabled={busy}>
            {t('question.keep')}
          </Button>
        </div>
      )}
    </div>
  )
}

export function OpenQuestions({ employment, onChanged }: JobProps) {
  return employment.questions
    .filter((question) => question.status === 'open')
    .map((question) => <OpenQuestion key={question.id} question={question} employment={employment} onChanged={onChanged} />)
}

export function EarlierQuestions({ questions }: { questions: WorkQuestion[] }) {
  const { t, language } = useI18n()
  const answered = questions.filter((question) => question.status === 'corrected' || question.status === 'kept')
  if (answered.length === 0) return null
  return (
    <Disclosure title={t('question.earlier')}>
      <RowList>
        {answered.map((question) => (
          <li key={question.id} className="py-3">
            <p className="font-medium">{t(`question.answered.${question.status as 'corrected' | 'kept'}`, { topic: t(`question.topic.${question.topic}`) })}</p>
            {question.message && <p className="text-sm">“{question.message}”</p>}
            {question.answer && <p className="text-sm">{t('question.answerText', { answer: question.answer })}</p>}
            <p className="text-sm text-muted">{formatDate(question.closed_at, language)}</p>
          </li>
        ))}
      </RowList>
    </Disclosure>
  )
}
