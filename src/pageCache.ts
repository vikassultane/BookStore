import type { PDFDocumentProxy } from 'pdfjs-dist'

export type Paper = {
  canvas: HTMLCanvasElement
  cssWidth: number
  cssHeight: number
}
export type PageSize = { width: number; height: number }

// Only completed rasters enter the visible sheet. The current page stays sharp
// while PDF.js resolves the next range or rerenders at a new zoom level.
export function createPageCache(pdf: PDFDocumentProxy, size: PageSize, zoom: number) {
  type Entry = { promise: Promise<Paper | null>; cancel: () => void }
  const jobs = new Map<number, Entry>()
  function get(number: number) {
    const cached = jobs.get(number)
    if (cached) return cached.promise
    let closed = false
    let stop = () => {}
    async function paint(): Promise<Paper | null> {
      const p = await pdf.getPage(number)
      if (closed) return null
      const natural = p.getViewport({ scale: 1 })
      const ratio = natural.height / natural.width
      // Fit a desktop sheet to the viewport. Do not shrink phone text to
      // miniature type just to squeeze unusually tall pages into view.
      const fit = Math.min(size.width, Math.max(440, size.height / ratio))
      const cssWidth = Math.floor(fit * zoom)
      const cssHeight = Math.round(cssWidth * ratio)
      const pixels = Math.min(
        devicePixelRatio || 1,
        2.5,
        4096 / Math.max(cssWidth, cssHeight),
        Math.sqrt(4_000_000 / (cssWidth * cssHeight)),
      )
      const viewport = p.getViewport({ scale: (cssWidth * pixels) / natural.width })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(viewport.width))
      canvas.height = Math.max(1, Math.round(viewport.height))
      canvas.style.width = cssWidth + 'px'
      canvas.style.height = cssHeight + 'px'
      const label = 'Page ' + number + ' of ' + pdf.numPages
      canvas.setAttribute('aria-label', label)
      const task = p.render({ canvas, viewport })
      stop = () => {
        task.cancel()
        p.cleanup()
      }
      try {
        await task.promise
      } catch (error) {
        if (closed) return null
        throw error
      }
      if (closed) return null
      // A scanned page or absent text layer must not prevent reading.
      void p
        .getTextContent()
        .then((content) => {
          if (closed) return
          const text = content.items
            .map((t) => ('str' in t ? t.str : ''))
            .join(' ')
            .trim()
          if (text) canvas.setAttribute('aria-label', label + '. ' + text)
        })
        .catch(() => {})
      return { canvas, cssWidth, cssHeight }
    }
    const entry = {
      promise: paint().catch((error) => {
        if (closed) return null
        jobs.delete(number)
        throw error
      }),
      cancel() {
        closed = true
        stop()
      },
    }
    jobs.set(number, entry)
    return entry.promise
  }
  function keep(page?: number) {
    for (const [n, entry] of jobs) {
      if (page !== undefined && (n === page || (zoom === 1 && Math.abs(page - n) === 1))) continue
      entry.cancel()
      jobs.delete(n)
    }
  }
  return { get, keep }
}
