import { Phone } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { formatPhone } from '@/utils/phone'

/** Calls the number when tapped. */
export function PhoneLink({ phone }: { phone: string }) {
  const { t } = useI18n()
  return (
    <a
      href={`tel:${phone.replace(/[^+\d]/g, '')}`}
      className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-sand-300 bg-white px-5 font-semibold hover:bg-sand-100"
    >
      <Phone className="size-5" aria-hidden />
      {t('common.call', { phone: phone.startsWith('+') ? formatPhone(phone) : phone })}
    </a>
  )
}
