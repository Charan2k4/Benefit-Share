import { useEffect, useState } from 'react'

interface Shape {
  size: number
  path: string
}

/** Draws a QR code. The library loads only when a code is really shown. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const [shape, setShape] = useState<Shape | null>(null)

  useEffect(() => {
    let active = true
    import('qrcode')
      .then(({ default: qrcode }) => {
        const { modules } = qrcode.create(text, { errorCorrectionLevel: 'M' })
        let path = ''
        for (let row = 0; row < modules.size; row++) {
          for (let column = 0; column < modules.size; column++) {
            if (modules.get(row, column)) path += `M${column},${row}h1v1h-1z`
          }
        }
        if (active) setShape({ size: modules.size, path })
      })
      .catch(() => undefined) // Offline: the code and the link next to it still work.
    return () => {
      active = false
    }
  }, [text])

  // Four empty modules around the code are part of the standard.
  return (
    <div className="aspect-square w-full max-w-60 rounded-lg border border-sand-200 bg-white">
      {shape && (
        <svg role="img" aria-label={label} viewBox={`-4 -4 ${shape.size + 8} ${shape.size + 8}`} shapeRendering="crispEdges" className="size-full">
          <path d={shape.path} fill="#000" />
        </svg>
      )}
    </div>
  )
}
