import { Alert } from '@/components/ui/Alert'
import { Card, SectionHeader } from '@/components/ui/Card'
import { StatusText } from '@/components/ui/Status'
import { Switch } from '@/components/ui/Switch'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { MessagePreferences, MessageTopic } from '@/types/api'

const TOPICS: MessageTopic[] = ['work', 'money', 'leave', 'help']

/**
 * Choose which news also comes on WhatsApp. Off until the user switches it on.
 * Not shown at all when the server cannot send WhatsApp messages.
 */
export function WhatsAppCard() {
  const { t } = useI18n()
  const { data, error, reload, setData } = useAsync(api.messagePreferences)
  const { busy, error: saveError, run } = useSubmit()
  if (error) return <LoadError error={error} onRetry={reload} />
  if (!data?.whatsapp_available) return null

  const save = async (change: Partial<MessagePreferences>) => {
    const next = { ...data, ...change }
    const saved = await run(() =>
      api.updateMessagePreferences({ whatsapp_on: next.whatsapp_on, work: next.work, money: next.money, leave: next.leave, help: next.help }),
    )
    if (saved) setData(saved)
  }

  return (
    <Card>
      <SectionHeader title={t('whatsapp.title')} description={t('whatsapp.hint')} />
      {data.whatsapp_test_mode && <Alert tone="warning" className="mb-3">{t('whatsapp.testMode')}</Alert>}
      {data.phone_verified ? (
        <>
          <Switch label={t('whatsapp.on')} checked={data.whatsapp_on} disabled={busy} onChange={(on) => void save({ whatsapp_on: on })} />
          {data.whatsapp_on && (
            <fieldset className="mt-3 border-t border-sand-200 pt-3">
              <legend className="sr-only">{t('whatsapp.topics')}</legend>
              <p aria-hidden className="font-semibold">
                {t('whatsapp.topics')}
              </p>
              {TOPICS.map((topic) => (
                <Switch key={topic} label={t(`whatsapp.${topic}`)} checked={data[topic]} disabled={busy} onChange={(on) => void save({ [topic]: on })} />
              ))}
              <p className="mt-2 text-sm text-muted">{t('whatsapp.stop')}</p>
            </fieldset>
          )}
        </>
      ) : (
        <StatusText tone="warning">{t('whatsapp.verifyFirst')}</StatusText>
      )}
      {saveError && <Alert tone="error" className="mt-3">{saveError}</Alert>}
    </Card>
  )
}
