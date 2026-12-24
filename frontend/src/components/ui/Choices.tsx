import { Check } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { useI18n } from '@/contexts/I18nContext'
import { cn } from '@/utils/cn'

interface Option<T extends string> {
  value: T
  label: string
  icon?: ReactNode
}

interface QuestionProps {
  label: string
  hint?: string
  optional?: boolean
  error?: string
  /** For short answers: two next to each other. */
  twoColumns?: boolean
}

function Question({ label, hint, optional, error, twoColumns, children }: QuestionProps & { children: ReactNode }) {
  const { t } = useI18n()
  const id = useId()
  return (
    <fieldset aria-describedby={hint ? id : undefined}>
      <legend className="mb-1.5 font-semibold text-ink">
        {label}
        {optional && <span className="ml-1 font-normal text-muted">({t('common.optional')})</span>}
      </legend>
      <div className={cn('grid gap-2', twoColumns && 'grid-cols-2')}>{children}</div>
      {hint && (
        <p id={id} className="mt-1.5 text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-1.5 text-sm font-medium text-red-700">
          {error}
        </p>
      )}
    </fieldset>
  )
}

function Answer({ type, name, option, checked, onChange }: { type: 'radio' | 'checkbox'; name: string; option: Option<string>; checked: boolean; onChange: () => void }) {
  return (
    <label className="relative flex min-h-14 cursor-pointer items-center gap-2.5 rounded-xl border-2 border-sand-200 bg-white px-3 py-2 font-medium leading-snug hover:border-brand-600 has-checked:border-brand-700 has-checked:bg-brand-50 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-600">
      <input type={type} name={name} checked={checked} onChange={onChange} className="sr-only" />
      {option.icon && <span className="shrink-0 text-brand-700">{option.icon}</span>}
      <span className="min-w-0 flex-1">{option.label}</span>
      {checked ? (
        <Check className="size-5 shrink-0 text-brand-700" aria-hidden />
      ) : (
        // An empty box says that several answers are possible.
        type === 'checkbox' && <span className="size-5 shrink-0 rounded border-2 border-sand-300" aria-hidden />
      )}
    </label>
  )
}

interface ChoicesProps<T extends string> extends QuestionProps {
  options: readonly Option<T>[]
  /** Null: nothing is chosen yet. */
  value: T | null
  onChange: (value: T) => void
}

/** One of a few answers, each as large as a button. For the keyboard and screen readers these are radio buttons. */
export function Choices<T extends string>({ options, value, onChange, ...question }: ChoicesProps<T>) {
  const name = useId()
  return (
    <Question {...question}>
      {options.map((option) => (
        <Answer key={option.value} type="radio" name={name} option={option} checked={value === option.value} onChange={() => onChange(option.value)} />
      ))}
    </Question>
  )
}

interface ManyChoicesProps<T extends string> extends QuestionProps {
  options: readonly Option<T>[]
  value: readonly T[]
  onChange: (value: T[]) => void
}

/** The same for questions with several answers: checkboxes. */
export function ManyChoices<T extends string>({ options, value, onChange, ...question }: ManyChoicesProps<T>) {
  const name = useId()
  const toggle = (chosen: T) => onChange(options.map((option) => option.value).filter((item) => (item === chosen) !== value.includes(item)))
  return (
    <Question {...question}>
      {options.map((option) => (
        <Answer key={option.value} type="checkbox" name={name} option={option} checked={value.includes(option.value)} onChange={() => toggle(option.value)} />
      ))}
    </Question>
  )
}
