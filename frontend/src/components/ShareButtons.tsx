/** Ways to pass on a link or a code. */
import { Copy, MessageCircle } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/Button'
import { useI18n } from '@/contexts/I18nContext'

export function CopyButton({ text, label, icon }: { text: string; label: string; icon?: ReactNode }) {
  const { t } = useI18n()
  const [result, setResult] = useState<'copied' | 'blocked' | null>(null)

  useEffect(() => {
    if (result !== 'copied') return
    const timer = setTimeout(() => setResult(null), 2000)
    return () => clearTimeout(timer)
  }, [result])

  const copy = () =>
    navigator.clipboard
      .writeText(text)
      .then(() => setResult('copied'))
      .catch(() => setResult('blocked'))

  return (
    <div className="space-y-1">
      {/* Older browsers have no clipboard at all, others ask for permission. */}
      <Button variant="secondary" onClick={() => (navigator.clipboard ? void copy() : setResult('blocked'))} icon={icon ?? <Copy className="size-5" aria-hidden />}>
        {result === 'copied' ? t('common.copied') : label}
      </Button>
      {result === 'blocked' && (
        <p role="alert" className="text-sm font-medium text-danger-700">
          {t('common.copyBlocked')}
        </p>
      )}
    </div>
  )
}

/** Opens WhatsApp with the message ready. The user picks the person and sends it. */
export function WhatsAppLink({ message, label }: { message: string; label: string }) {
  return (
    <a
      href={`https://wa.me/?text=${encodeURIComponent(message)}`}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-lg bg-brand-700 px-6 text-lg font-semibold text-white hover:bg-brand-800 sm:w-auto"
    >
      <MessageCircle className="size-6" aria-hidden />
      {label}
    </a>
  )
}
