import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, FileText } from 'lucide-react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { Close, Modal } from './common'
import './navigator.css'

const batch = 9
const groupOf = (n: number) => Math.floor((n - 1) / batch)
const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }

type NavigatorProps = {
  pdf: PDFDocumentProxy
  page: number
  jump: (n: number) => void
  close: () => void
}

export default function PageNavigator({ pdf, page, jump, close }: NavigatorProps) {
  const [group, setGroup] = useState(() => groupOf(page))
  const grid = useRef<HTMLDivElement>(null)
  const nextFocus = useRef<number | null>(null)
  const groups = Math.ceil(pdf.numPages / batch)
  const first = group * batch + 1
  const count = Math.min(batch, pdf.numPages - first + 1)

  useEffect(() => {
    const root = grid.current!
    root.scrollTop = 0
    if (nextFocus.current !== null) {
      root.querySelectorAll('button')[nextFocus.current - first]?.focus()
      nextFocus.current = null
    } else {
      root.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
    }

    // Keep the active page responsive. Only the open batch requests thumbnails,
    // and each rendering job owns a separate, small canvas.
    const canvases = root.querySelectorAll('canvas')
    const pending = new Set<RenderTask>()
    let disposed = false
    let cursor = 0
    async function renderNext() {
      while (!disposed && cursor < canvases.length) {
        const index = cursor++
        const canvas = canvases[index]
        const n = first + index
        let task: RenderTask | undefined
        try {
          const p = await pdf.getPage(n)
          if (disposed) return
          const { width, height } = p.getViewport({ scale: 1 })
          const viewport = p.getViewport({ scale: Math.min(276 / width, 320 / height) })
          canvas.width = Math.max(1, Math.round(viewport.width))
          canvas.height = Math.max(1, Math.round(viewport.height))
          task = p.render({ canvas, viewport })
          pending.add(task)
          await task.promise
          if (disposed) return
          canvas.dataset.preview = 'ready'
          // Release distant page resources without touching the active spread.
          if (Math.abs(n - page) > 1) p.cleanup()
        } catch {
          if (!disposed) canvas.dataset.preview = 'unavailable'
        } finally {
          if (task) pending.delete(task)
        }
      }
    }

    // Skip intermediate batches when quickly moving through a long book.
    const timer = setTimeout(() => {
      void renderNext()
      void renderNext()
    }, 90)
    return () => {
      disposed = true
      clearTimeout(timer)
      pending.forEach((task) => task.cancel())
    }
  }, [first, page, pdf])

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, n: number) {
    const delta = steps[event.key]
    if (!delta) return
    event.preventDefault()
    event.stopPropagation()
    const target = n + delta
    if (target < 1 || target > pdf.numPages) return
    if (groupOf(target) === group) {
      grid.current?.querySelectorAll('button')[target - first]?.focus()
    } else {
      nextFocus.current = target
      setGroup(groupOf(target))
    }
  }

  return (
    <Modal label="Browse pages" kind="navigator-modal" close={close}>
      <Close close={close} />
      <div className="nav-heading">
        <h3>Browse pages</h3>
        <button
          disabled={group === groupOf(page)}
          onClick={() => setGroup(groupOf(page))}
          aria-label={'Show current page ' + page}
        >
          <BookOpen /> Reading page {page} of {pdf.numPages}
        </button>
      </div>
      <div ref={grid} className="nav-previews">
        {Array.from({ length: count }, (_, i) => {
          const n = first + i
          return (
            <button
              key={n}
              aria-label={'Go to page ' + n}
              aria-current={n === page ? 'page' : undefined}
              onKeyDown={(event) => moveFocus(event, n)}
              onClick={() => {
                jump(n)
                close()
              }}
            >
              <span className="nav-paper" aria-hidden="true">
                <canvas />
                <span>
                  <FileText />
                  <small>No preview</small>
                </span>
              </span>
              <span className="nav-folio">
                {n === page && <Check />}
                {n}
              </span>
            </button>
          )
        })}
      </div>
      {groups > 1 && (
        <div className="nav-ranges">
          <span className="visually-hidden" aria-live="polite">
            Showing pages {first} to {first + count - 1} of {pdf.numPages}
          </span>
          <button
            className="icon"
            aria-label="Previous pages"
            disabled={group === 0}
            onClick={() => setGroup(group - 1)}
          >
            <ChevronLeft />
          </button>
          <label>
            <select
              aria-label="Page range"
              value={group}
              onChange={(e) => setGroup(Number(e.target.value))}
            >
              {Array.from({ length: groups }, (_, i) => {
                const start = i * batch + 1
                const end = Math.min(pdf.numPages, (i + 1) * batch)
                return (
                  <option key={i} value={i}>
                    {start === end ? 'Page ' + start : 'Pages ' + start + '–' + end}
                  </option>
                )
              })}
            </select>
            <ChevronDown />
          </label>
          <button
            className="icon"
            aria-label="Next pages"
            disabled={group === groups - 1}
            onClick={() => setGroup(group + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </Modal>
  )
}
