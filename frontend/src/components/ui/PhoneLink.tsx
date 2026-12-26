import { Phone } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { formatPhone } from '@/utils/phone'

/** Calls the number when tapped. */
export function PhoneLink({ phone }: { phone: string }) {
  const { t } = useI18n()
  return (
    <a
      href={`tel:${phone.replace(/[^+\d]/g, '')}`}
      className="inline-flex min-h-12 items-center gap-2 rounded-lg border border-edge bg-white px-5 font-semibold text-brand-700 hover:bg-brand-50"
    >
      <Phone className="size-5" aria-hidden />
      {t('common.call', { phone: phone.startsWith('+') ? formatPhone(phone) : phone })}
    </a>
  )
}
