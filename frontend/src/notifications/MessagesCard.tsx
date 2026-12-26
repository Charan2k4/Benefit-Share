import { Alert } from '@/components/ui/Alert'
import { Disclosure } from '@/components/ui/Disclosure'
import { Block, RowList, SectionHeader } from '@/components/ui/Section'
import { StatusText, type StatusTone } from '@/components/ui/Status'
import { Switch } from '@/components/ui/Switch'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { useMessageText } from '@/notifications/text'
import { api } from '@/services/api'
import type { Delivery, MessagePreferences, MessageTopic } from '@/types/api'
import { formatDateTime } from '@/utils/money'

const TOPICS: MessageTopic[] = ['work', 'money', 'leave', 'help']

const tones: Partial<Record<Delivery['status'], StatusTone>> = { delivered: 'success', read: 'success', failed: 'error' }

/** The last messages outside the app, with the status the provider reported. */
function Deliveries() {
  const { t, language } = useI18n()
  const text = useMessageText()
  const { data, error, reload } = useAsync(api.deliveries)
  if (error) return <LoadError error={error} onRetry={reload} />
  if (!data) return null
  if (data.length === 0) return <p className="text-muted">{t('messages.none')}</p>
  return (
    <RowList>
      {data.map((delivery) => (
        <li key={delivery.id} className="py-3">
          <p>{text('notifications', delivery.code, delivery.params, t('notifications.generic'))}</p>
          <p className="text-sm text-muted">
            {formatDateTime(delivery.created_at, language)} · {t(`messages.${delivery.channel}`)}
          </p>
          <StatusText tone={tones[delivery.status]}>{t(`messages.status.${delivery.status}`)}</StatusText>
        </li>
      ))}
    </RowList>
  )
}

/**
 * Which news also comes on WhatsApp or by SMS. Both are off until the person
 * switches them on, and each is offered only when the server can really send.
 */
export function MessagesCard() {
  const { t } = useI18n()
  const { data, error, reload, setData } = useAsync(api.messagePreferences)
  const { busy, error: saveError, run } = useSubmit()
  if (error) return <LoadError error={error} onRetry={reload} />
  if (!data || !(data.whatsapp_available || data.sms_available)) return null

  const save = async (change: Partial<MessagePreferences>) => {
    const { whatsapp_on, sms_on, work, money, leave, help } = { ...data, ...change }
    const saved = await run(() => api.updateMessagePreferences({ whatsapp_on, sms_on, work, money, leave, help }))
    if (saved) setData(saved)
  }
  const testMode = (data.whatsapp_available && data.whatsapp_test_mode) || (data.sms_available && data.sms_test_mode)
  const on = (data.whatsapp_available && data.whatsapp_on) || (data.sms_available && data.sms_on)

  return (
    <Block>
      <SectionHeader title={t('messages.title')} description={t('messages.hint')} />
      {testMode && <Alert tone="warning" className="mb-3">{t('messages.testMode')}</Alert>}
      {data.phone_verified ? (
        <>
          {data.whatsapp_available && <Switch label={t('messages.whatsappOn')} hint={t('messages.whatsappStop')} checked={data.whatsapp_on} disabled={busy} onChange={(value) => void save({ whatsapp_on: value })} />}
          {data.sms_available && <Switch label={t('messages.smsOn')} hint={t('messages.smsHint')} checked={data.sms_on} disabled={busy} onChange={(value) => void save({ sms_on: value })} />}
          {on && (
            <>
              <fieldset className="mt-3 border-t border-sand-300 pt-3">
                <legend className="sr-only">{t('messages.topics')}</legend>
                <p aria-hidden className="font-semibold">
                  {t('messages.topics')}
                </p>
                {TOPICS.map((topic) => (
                  <Switch key={topic} label={t(`messages.${topic}`)} checked={data[topic]} disabled={busy} onChange={(value) => void save({ [topic]: value })} />
                ))}
              </fieldset>
              <Disclosure title={t('messages.sent')}>
                <Deliveries />
              </Disclosure>
            </>
          )}
        </>
      ) : (
        <StatusText tone="warning">{t('messages.verifyFirst')}</StatusText>
      )}
      {saveError && <Alert tone="error" className="mt-3">{saveError}</Alert>}
    </Block>
  )
}
