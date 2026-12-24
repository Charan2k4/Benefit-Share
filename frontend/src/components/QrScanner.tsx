/**
 * Reads a QR code with the phone's camera. If the camera is blocked or
 * missing, a photo of the code works too. Pictures never leave the phone.
 */
import { Camera } from 'lucide-react'
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { useI18n } from '@/contexts/I18nContext'
import type { TranslationKey } from '@/i18n'

type State = 'starting' | 'scanning' | 'denied' | 'unavailable'

const MAX_SIDE = 800 // enough detail for a QR code, and fast on old phones
const PAUSE_MS = 150

async function readImage(source: CanvasImageSource, width: number, height: number): Promise<string | null> {
  const { default: jsQR } = await import('jsqr')
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context || canvas.width === 0 || canvas.height === 0) return null
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  const image = context.getImageData(0, 0, canvas.width, canvas.height)
  return jsQR(image.data, image.width, image.height)?.data ?? null
}

interface QrScannerProps {
  /** Return false when the code is not one of ours: scanning goes on. */
  onRead: (text: string) => boolean
  onClose: () => void
}

export function QrScanner({ onRead, onClose }: QrScannerProps) {
  const { t } = useI18n()
  const video = useRef<HTMLVideoElement>(null)
  const readRef = useRef(onRead)
  readRef.current = onRead
  const [state, setState] = useState<State>('starting')
  const [problem, setProblem] = useState<TranslationKey | null>(null)

  useEffect(() => {
    let stopped = false
    let stream: MediaStream | null = null
    let timer = 0

    const look = async () => {
      const element = video.current
      if (stopped || !element) return
      const text = element.videoWidth > 0 ? await readImage(element, element.videoWidth, element.videoHeight).catch(() => null) : null
      if (stopped) return
      if (text !== null) {
        if (readRef.current(text)) return
        setProblem('scan.wrongCode')
      }
      timer = window.setTimeout(() => void look(), PAUSE_MS)
    }

    const start = async () => {
      // Browsers offer the camera only on https (or localhost).
      if (!navigator.mediaDevices?.getUserMedia) {
        setState('unavailable')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      } catch (error) {
        const denied = error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'SecurityError')
        if (!stopped) setState(denied ? 'denied' : 'unavailable')
        return
      }
      if (stopped || !video.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      video.current.srcObject = stream
      await video.current.play().catch(() => undefined)
      if (stopped) return
      setState('scanning')
      void look()
    }

    void start()
    return () => {
      stopped = true
      window.clearTimeout(timer)
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  const readPhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = '' // the same photo can be chosen again
    if (!file) return
    setProblem(null)
    try {
      const picture = await createImageBitmap(file)
      const text = await readImage(picture, picture.width, picture.height)
      picture.close()
      if (text === null) setProblem('scan.notFound')
      else if (!onRead(text)) setProblem('scan.wrongCode')
    } catch {
      setProblem('scan.notFound')
    }
  }

  const cameraWorks = state === 'starting' || state === 'scanning'
  return (
    <div className="space-y-4">
      {cameraWorks ? (
        <div>
          <p className="mb-2 font-semibold">{t(state === 'starting' ? 'scan.starting' : 'scan.title')}</p>
          <div className="relative overflow-hidden rounded-2xl bg-ink">
            <video ref={video} playsInline muted className="aspect-square w-full object-cover" />
            <div aria-hidden className="pointer-events-none absolute inset-[15%] rounded-2xl border-4 border-white/90" />
          </div>
        </div>
      ) : (
        <Alert tone="warning">{t(state === 'denied' ? 'scan.denied' : 'scan.unavailable')}</Alert>
      )}
      {problem && <Alert tone="warning">{t(problem)}</Alert>}
      <div className="flex flex-wrap gap-3">
        {!cameraWorks && (
          <label className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand-700 px-5 font-semibold text-white focus-within:ring-4 focus-within:ring-brand-200 hover:bg-brand-800">
            <Camera className="size-5" aria-hidden />
            {t('scan.photo')}
            <input type="file" accept="image/*" capture="environment" onChange={(event) => void readPhoto(event)} className="sr-only" />
          </label>
        )}
        <Button variant="secondary" onClick={onClose}>
          {t('scan.close')}
        </Button>
      </div>
    </div>
  )
}
