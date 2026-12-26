/** Worker: write a request for help, check what the homes will see, then share it or keep it as a draft. */
import { useState, type FormEvent } from 'react'
import { AidFacts } from '@/assistance/AidFacts'
import { PURPOSES } from '@/assistance/options'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Choices, ManyChoices } from '@/components/ui/Choices'
import { TextAreaField, TextField } from '@/components/ui/Field'
import { Block, Panel } from '@/components/ui/Section'
import { useI18n } from '@/contexts/I18nContext'
import { useDraft } from '@/hooks/useDraft'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { AidKind, AidPurpose, AidRequest } from '@/types/api'
import { newClientReference } from '@/utils/clientRef'
import { parseAmount, todayIso } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

/** A home where the worker works now. */
export interface Home {
  employmentId: string
  employerId: string
  name: string
}

interface Typed {
  kind: AidKind
  purpose: AidPurpose | null
  amount: string
  repay: string
  homes: string[]
  message: string
  day: string
  reference: string
}

const KINDS: readonly AidKind[] = ['gift', 'loan', 'other']

const typedFrom = (draft: AidRequest | null, purpose: AidPurpose | null, homes: Home[]): Typed => ({
  kind: draft?.kind ?? 'gift',
  purpose: draft?.purpose ?? purpose,
  amount: draft?.amount ? String(Number(draft.amount)) : '',
  repay: draft?.repay_plan ?? '',
  homes: draft ? draft.draft_homes : homes.length === 1 ? [homes[0].employmentId] : [],
  message: draft?.message ?? '',
  day: draft?.needed_by ?? '',
  reference: newClientReference(),
})

interface Props {
  homes: Home[]
  /** A request that was saved earlier and that nobody has seen. */
  draft: AidRequest | null
  purpose: AidPurpose | null
  onDone: (result: 'shared' | 'saved') => void
  onCancel: () => void
}

export function AskForHelp({ homes, draft, purpose, onDone, onCancel }: Props) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const { value: form, update, clear, restored } = useDraft<Typed>(`help-${draft?.id ?? purpose ?? 'new'}`, () => typedFrom(draft, purpose, homes))
  const [checking, setChecking] = useState(false)
  const [errors, setErrors] = useState<{ purpose?: string; amount?: string; homes?: string; message?: string }>({})
  // A home the worker has left since then cannot be asked.
  const chosen = homes.filter((home) => form.homes.includes(home.employmentId))
  const isMoney = form.kind !== 'other'

  const details = (ready: Typed & { purpose: AidPurpose }) => ({
    kind: ready.kind,
    purpose: ready.purpose,
    amount: isMoney ? parseAmount(ready.amount) : null,
    repay_plan: ready.kind === 'loan' ? blankToNull(ready.repay) : null,
    message: blankToNull(ready.message),
    needed_by: ready.day || null,
    employment_ids: chosen.map((home) => home.employmentId),
  })
  type Details = ReturnType<typeof details>

  const save = async (body: Details, asDraft: boolean) => {
    const saved = await run(async () => {
      if (!draft) return api.askForMoney({ ...body, draft: asDraft, client_reference: form.reference })
      const changed = await api.changeDraft(draft.id, body)
      return asDraft ? changed : api.sendDraft(draft.id)
    })
    if (!saved) return
    clear()
    onDone(asDraft ? 'saved' : 'shared')
  }

  const needPurpose = (): AidPurpose | null => {
    if (!form.purpose) setErrors({ purpose: t('plan.choose') })
    return form.purpose
  }
  const keep = () => {
    const what = needPurpose()
    if (what) void save(details({ ...form, purpose: what }), true)
  }
  const check = (event: FormEvent) => {
    event.preventDefault()
    const found = {
      purpose: form.purpose ? undefined : t('plan.choose'),
      amount: !isMoney || parseAmount(form.amount) ? undefined : t('salary.invalidAmount'),
      homes: chosen.length > 0 ? undefined : t('aid.homesMissing'),
      message: isMoney || form.message.trim() ? undefined : t('aid.needMissing'),
    }
    setErrors(found)
    if (!Object.values(found).some(Boolean)) setChecking(true)
  }
  const cancel = () => {
    clear()
    onCancel()
  }

  if (checking && form.purpose) {
    const body = details({ ...form, purpose: form.purpose })
    return (
      <Panel className="space-y-4">
        <h2 className="text-xl font-semibold">{t('aid.check.title')}</h2>
        <AidFacts {...body} />
        <div>
          <p className="font-semibold">{t('aid.check.who')}</p>
          <ul className="list-disc pl-6">
            {chosen.map((home) => (
              <li key={home.employmentId}>{home.name}</li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-muted">{t('aid.check.nobodyElse')}</p>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button size="lg" onClick={() => void save(body, false)} loading={busy}>
            {t('aid.send')}
          </Button>
          <Button size="lg" variant="secondary" onClick={() => setChecking(false)} disabled={busy}>
            {t('review.change')}
          </Button>
        </div>
      </Panel>
    )
  }

  return (
    <Block>
      <form onSubmit={check} noValidate className="space-y-5">
        {restored && <p className="text-sm font-medium text-terracotta-800">{t('draft.restored')}</p>}
        <Choices label={t('aid.kind')} options={KINDS.map((value) => ({ value, label: t(`aid.kind.${value}`) }))} value={form.kind} onChange={(kind) => update({ kind })} />
        <Choices
          label={t('aid.purpose')}
          options={PURPOSES.map(({ purpose: value, icon }) => ({ value, icon, label: t(`aid.${value}`) }))}
          value={form.purpose}
          onChange={(value) => update({ purpose: value })}
          error={errors.purpose}
          twoColumns
        />
        {isMoney && (
          <TextField
            label={t('aid.amount')}
            inputMode="decimal"
            autoComplete="off"
            maxLength={14}
            value={form.amount}
            onChange={(event) => update({ amount: event.target.value })}
            error={errors.amount}
          />
        )}
        {form.kind === 'loan' && (
          <TextField label={t('aid.repay')} hint={t('aid.repayHint')} optional maxLength={300} value={form.repay} onChange={(event) => update({ repay: event.target.value })} />
        )}
        <ManyChoices
          label={t('aid.homes')}
          options={homes.map((home) => ({ value: home.employmentId, label: home.name }))}
          value={form.homes}
          onChange={(value) => update({ homes: value })}
          error={errors.homes}
        />
        <TextAreaField
          label={t(isMoney ? 'aid.message' : 'aid.need')}
          hint={t('aid.messageHint')}
          optional={isMoney}
          maxLength={500}
          value={form.message}
          onChange={(event) => update({ message: event.target.value })}
          error={errors.message}
        />
        <TextField label={t('aid.neededBy')} type="date" optional min={todayIso()} value={form.day} onChange={(event) => update({ day: event.target.value })} />
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" size="lg" disabled={busy}>
            {t('ending.next')}
          </Button>
          <Button size="lg" variant="secondary" onClick={keep} loading={busy}>
            {t('aid.keep')}
          </Button>
          <Button size="lg" variant="ghost" onClick={cancel} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </div>
        <p className="text-sm text-muted">{t('aid.notShared')}</p>
      </form>
    </Block>
  )
}
