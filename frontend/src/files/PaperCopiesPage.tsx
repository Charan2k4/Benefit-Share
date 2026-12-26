import { useState, type ChangeEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Choices } from '@/components/ui/Choices'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { EmptyState } from '@/components/ui/EmptyState'
import { SelectField } from '@/components/ui/Field'
import { Block, RowList, Section } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useKindName } from '@/files/kindName'
import { OpenCopy } from '@/files/OpenCopy'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import { removePaperCopy, savePaperCopy } from '@/services/paperFiles'
import type { FileKind, FileReader, FilesHome, WorkerFile } from '@/types/api'
import { formatDate } from '@/utils/money'

const KINDS: readonly FileKind[] = [
  'aadhaar',
  'bank_passbook',
  'ration_card',
  'eshram_card',
  'pan',
  'voter_id',
  'address_proof',
  'photo',
  'income_certificate',
  'birth_certificate',
  'mother_child_card',
  'other',
]

function AddCopy({ onSaved, onCancel }: { onSaved: (home: FilesHome) => void; onCancel: () => void }) {
  const { t } = useI18n()
  const nameOf = useKindName()
  const { profile } = useAuth()
  const [kind, setKind] = useState<FileKind | ''>('')
  const { busy, error, run } = useSubmit()

  const chosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const [file] = Array.from(event.target.files ?? [])
    event.target.value = '' // the same file can be chosen again after a problem
    if (!file || !profile || !kind) return
    const home = await run(() => savePaperCopy(profile.id, kind, file))
    if (home) onSaved(home)
  }
  return (
    <Block className="space-y-4">
      <SelectField
        label={t('files.which')}
        value={kind}
        onChange={(event) => setKind(event.target.value as FileKind | '')}
        options={[{ value: '', label: t('files.choosePaper') }, ...KINDS.map((value) => ({ value, label: nameOf(value) }))]}
      />
      {kind === 'aadhaar' && <Alert>{t('files.noAadhaar')}</Alert>}
      {kind && (
        <div>
          <label className="inline-flex min-h-14 cursor-pointer items-center justify-center rounded-lg bg-brand-700 px-6 text-lg font-semibold text-white has-disabled:opacity-60 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-600">
            {t(busy ? 'files.saving' : 'files.choose')}
            <input type="file" accept="image/*,application/pdf" className="sr-only" disabled={busy} onChange={(event) => void chosen(event)} />
          </label>
          <p className="mt-2 text-sm text-muted">{t('files.rules')}</p>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <Button variant="secondary" onClick={onCancel} disabled={busy}>
        {t('common.cancel')}
      </Button>
    </Block>
  )
}

/** Exactly one person, after one more question. */
function ShareCopy({ file, readers, onSaved, onCancel }: { file: WorkerFile; readers: FileReader[]; onSaved: (home: FilesHome) => void; onCancel: () => void }) {
  const { t } = useI18n()
  const [chosen, setChosen] = useState<string | null>(null)
  const { busy, error, run } = useSubmit()
  const idOf = (reader: FileReader) => reader.match_id ?? reader.recipient_id ?? ''
  const reader = readers.find((item) => idOf(item) === chosen)
  const share = async () => {
    const home = reader && (await run(() => api.shareFile(file.id, reader)))
    if (home) onSaved(home)
  }
  return (
    <div className="space-y-4 border-l-2 border-brand-700 pl-4">
      {readers.length === 0 ? (
        <p>{t('files.nobody')}</p>
      ) : (
        <Choices
          label={t('files.shareWith')}
          options={readers.map((item) => ({ value: idOf(item), label: `${item.name}, ${t(`files.reader.${item.reason}`)}` }))}
          value={chosen}
          onChange={setChosen}
        />
      )}
      {reader && <p>{t('files.shareExplain', { name: reader.name })}</p>}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        {readers.length > 0 && (
          <Button onClick={() => void share()} loading={busy} disabled={!reader}>
            {t('files.shareButton')}
          </Button>
        )}
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  )
}

function CopyRow({ file, readers, onChanged, onRemoved }: { file: WorkerFile; readers: FileReader[]; onChanged: (home: FilesHome) => void; onRemoved: () => void }) {
  const { t, language } = useI18n()
  const nameOf = useKindName()
  const [sharing, setSharing] = useState(false)
  const { busy, error, run } = useSubmit()
  const date = (value: string) => formatDate(value, language)
  const stop = async (shareId: string) => {
    const home = await run(() => api.stopFileShare(file.id, shareId))
    if (home) onChanged(home)
  }
  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-semibold">{nameOf(file.kind)}</p>
        <p className="text-sm text-muted">{t('files.addedOn', { date: date(file.created_at) })}</p>
      </div>
      <OpenCopy id={file.id} kind={file.kind} />
      {error && <Alert tone="error">{error}</Alert>}
      {file.shares.length > 0 && (
        <ul className="space-y-2">
          {file.shares.map((share) =>
            share.revoked_at ? (
              <li key={share.id} className="text-sm text-muted">
                {t('files.stopped', { name: share.name, date: date(share.revoked_at) })}
              </li>
            ) : (
              <li key={share.id} className="border-l-2 border-terracotta-500 pl-3">
                <StatusText tone="warning">{t('files.sharedWith', { name: share.name })}</StatusText>
                <p className="text-sm text-muted">{share.last_opened_at ? t('files.lastOpened', { date: date(share.last_opened_at) }) : t('files.neverOpened')}</p>
                <Button variant="ghost" className="-ml-5" onClick={() => void stop(share.id)} loading={busy}>
                  {t('files.stop')}
                </Button>
              </li>
            ),
          )}
        </ul>
      )}
      {sharing ? (
        <ShareCopy
          file={file}
          readers={readers}
          onSaved={(home) => {
            setSharing(false)
            onChanged(home)
          }}
          onCancel={() => setSharing(false)}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-x-3">
          <Button variant="secondary" onClick={() => setSharing(true)}>
            {t('files.share')}
          </Button>
          <ConfirmAction label={t('files.remove')} explain={t('files.removeExplain')} action={() => removePaperCopy(file.id)} onDone={onRemoved} />
        </div>
      )}
    </li>
  )
}

/** Worker: photos of papers, private until the worker lets one person open one of them. */
export function PaperCopiesPage() {
  const { t } = useI18n()
  const { data, error, loading, reload, setData } = useAsync(api.files)
  const [adding, setAdding] = useState(false)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('files.title')} subtitle={t('files.hint')} backTo="/worker/help/papers" />
      {adding ? (
        <AddCopy
          onSaved={(home) => {
            setAdding(false)
            setData(home)
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <Button size="lg" className="w-full sm:w-auto" onClick={() => setAdding(true)}>
          {t('files.add')}
        </Button>
      )}
      {data.files.length === 0 ? (
        <EmptyState title={t('files.none')} description={t('files.noneHint')} />
      ) : (
        <Section title={t('files.mine')}>
          <RowList>
            {data.files.map((file) => (
              <CopyRow key={file.id} file={file} readers={data.readers} onChanged={setData} onRemoved={reload} />
            ))}
          </RowList>
        </Section>
      )}
    </div>
  )
}
