import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { Hand, LoaderCircle } from 'lucide-react'
import { createPageCache, type PageSize } from './pageCache'
import { pageTurns, type Effect, type Direction } from './pageTurn'

export type Tone = 'natural' | 'warm' | 'night'
export type Turn = (step: Direction) => void

type Props = {
  pdf: PDFDocumentProxy
  page: number
  jump: (n: number) => void
  zoom: number
  setZoom: (n: number) => void
  tone: Tone
  effect: Effect
  turn: RefObject<Turn | null>
  fail: (value: boolean) => void
  prefetch: boolean
}

export default function PageStage({
  pdf,
  page,
  jump,
  zoom,
  setZoom,
  tone,
  effect,
  turn,
  fail,
  prefetch,
}: Props) {
  const viewer = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const print = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const anchor = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const [size, resize] = useState<PageSize | null>(null)
  const [waiting, setWaiting] = useState(true)
  const [hint, setHint] = useState(false)
  const hinted = useRef(false)
  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const width = Math.floor(contentRect.width),
        height = Math.floor(contentRect.height)
      if (width > 0 && height > 0)
        resize((s) => (s?.width === width && s.height === height ? s : { width, height }))
    })
    observer.observe(viewer.current!)
    return () => observer.disconnect()
  }, [])
  const cache = useMemo(() => (size ? createPageCache(pdf, size, zoom) : null), [pdf, size, zoom])
  useEffect(() => () => cache?.keep(), [cache])
  useEffect(() => {
    if (!cache) return
    const box = viewer.current!,
      surface = sheet.current!,
      layer = overlay.current!
    let disposed = false
    let controller: ReturnType<typeof pageTurns> | undefined
    let preload: number | undefined, hideTip: number | undefined
    const spinner = window.setTimeout(() => {
      if (!disposed) setWaiting(true)
    }, 200)
    cache.keep(page)
    void cache
      .get(page)
      .then((paper) => {
        if (disposed || !paper) return
        clearTimeout(spinner)
        print.current!.replaceChildren(paper.canvas)
        layer.hidden = true
        layer.width = 0
        layer.height = 0
        const point = anchor.current
        anchor.current = null
        if (point && zoom > 1) {
          // Keep the passage under the reader's finger after a double tap.
          const rect = surface.getBoundingClientRect()
          box.scrollBy(
            rect.left + rect.width * point.x - point.left,
            rect.top + rect.height * point.y - point.top,
          )
        } else box.scrollTo(0, 0)
        setWaiting(false)
        if (!hinted.current && pdf.numPages > 1 && matchMedia('(pointer: coarse)').matches) {
          hinted.current = true
          try {
            if (!localStorage.getItem('bookstore:touch-help')) {
              setHint(true)
              localStorage.setItem('bookstore:touch-help', '1')
              hideTip = window.setTimeout(() => setHint(false), 4200)
            }
          } catch {
            /* Reading works without persistent site storage. */
          }
        }
        controller = pageTurns({
          stage: stage.current!,
          sheet: surface,
          overlay: layer,
          current: paper,
          page,
          total: pdf.numPages,
          zoom,
          effect,
          get: cache.get,
          commit: jump,
          interacted: () => setHint(false),
          zoomAt: (x, y) => {
            if (zoom === 1) {
              const rect = surface.getBoundingClientRect()
              anchor.current = {
                x: (x - rect.left) / rect.width,
                y: (y - rect.top) / rect.height,
                left: x,
                top: y,
              }
              setZoom(1.75)
            } else setZoom(1)
          },
        })
        turn.current = controller.turn
        // Do not pull extra ranges from a large Drive book until a gesture begins.
        if (zoom === 1 && prefetch) {
          preload = window.setTimeout(async () => {
            for (const n of [page + 1, page - 1]) {
              if (disposed) return
              if (n >= 1 && n <= pdf.numPages) await cache.get(n).catch(() => {})
            }
          }, 140)
        }
      })
      .catch(() => {
        if (!disposed) fail(true)
      })
    return () => {
      disposed = true
      clearTimeout(spinner)
      clearTimeout(preload)
      clearTimeout(hideTip)
      setHint(false)
      turn.current = null
      controller?.destroy()
    }
  }, [cache, page, turn, pdf, zoom, jump, setZoom, effect, prefetch, fail])
  return (
    <div className={'reader-space tone-' + tone}>
      <div ref={viewer} className={'viewer' + (zoom === 1 ? ' swipe-enabled' : '')} aria-busy={waiting}>
        <div ref={stage} className="page-stage">
          <div className="page-sheet" ref={sheet}>
            <div className="page-print" ref={print} />
            <canvas className="turn-overlay" hidden aria-hidden="true" ref={overlay} />
          </div>
        </div>
      </div>
      {waiting && (
        <div className="paper-wait" role="status">
          <LoaderCircle />
          Opening page {page}…
        </div>
      )}
      {hint && !waiting && (
        <div className="turn-tip">
          <Hand />
          Swipe to turn · Double-tap to zoom
        </div>
      )}
    </div>
  )
}
