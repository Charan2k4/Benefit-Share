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
      <div className={cn('grid border-t border-sand-300', twoColumns && 'grid-cols-2 gap-x-4')}>{children}</div>
      {hint && (
        <p id={id} className="mt-1.5 text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-1.5 text-sm font-medium text-danger-700">
          {error}
        </p>
      )}
    </fieldset>
  )
}

function Answer({ type, name, option, checked, onChange }: { type: 'radio' | 'checkbox'; name: string; option: Option<string>; checked: boolean; onChange: () => void }) {
  return (
    <label className="relative flex min-h-13 cursor-pointer items-center gap-3 border-b border-sand-300 py-2 font-medium leading-snug hover:bg-sand-100 has-checked:bg-brand-50 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-600">
      <input type={type} name={name} checked={checked} onChange={onChange} className="sr-only" />
      {/* A round mark: one answer. A square mark: several answers are possible. */}
      <span
        className={cn(
          'ml-1 flex size-6 shrink-0 items-center justify-center border-2',
          type === 'radio' ? 'rounded-full' : 'rounded',
          checked ? 'border-brand-700 bg-brand-700 text-white' : 'border-edge bg-white',
        )}
        aria-hidden
      >
        {checked && <Check className="size-4" strokeWidth={3} />}
      </span>
      {option.icon && <span className="shrink-0 text-brand-700">{option.icon}</span>}
      <span className="min-w-0 flex-1">{option.label}</span>
    </label>
  )
}

interface ChoicesProps<T extends string> extends QuestionProps {
  options: readonly Option<T>[]
  /** Null: nothing is chosen yet. */
  value: T | null
  onChange: (value: T) => void
}

/** One of a few answers, each a row as tall as a button. For the keyboard and screen readers these are radio buttons. */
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
