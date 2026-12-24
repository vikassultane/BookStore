import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  BookMarked,
  BookmarkPlus,
  BookmarkCheck,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Minus,
  Plus,
  X,
} from 'lucide-react'
import { openDrivePdf } from './drivePdf'
import { driveUrl, pdfUrl, readingKey, type Book } from './model'
import { Close, DownloadBook, Modal, Save, useLocal } from './common'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import './reader.css'

export default function Reader({
  book,
  startPage,
  saved,
  toggle,
  close,
}: {
  book: Book
  startPage?: number
  saved: boolean
  toggle: () => void
  close: () => void
}) {
  const [page, setPage] = useLocal('page:' + readingKey(book), 1)
  useEffect(() => {
    if (startPage) setPage(startPage)
  }, [startPage, setPage])
  const [length, setLength] = useState(0)
  return (
    <Modal label={'Reading ' + book.title} kind="reader" close={close}>
      <div className="reader-top">
        <button className="icon" aria-label="Close reader" onClick={close}>
          <X />
        </button>
        <div className="reader-name">
          <b>{book.title}</b>
          <small>{book.author}</small>
        </div>
        {length > 0 && (
          <PageBookmarks id={readingKey(book)} page={page} length={length} jump={setPage} />
        )}
        <Save saved={saved} toggle={toggle} />
        {book.drive && (
          <a
            href={driveUrl(book, 'view')}
            className="icon"
            target="_blank"
            rel="noreferrer"
            title="Open in Drive"
            aria-label="Open in Drive"
          >
            <ExternalLink />
          </a>
        )}
        <DownloadBook book={book} compact />
      </div>
      <PdfReader book={book} page={page} setPage={setPage} onReady={setLength} />
    </Modal>
  )
}
function PageBookmarks({
  id,
  page,
  length,
  jump,
}: {
  id: string
  page: number
  length: number
  jump: (n: number) => void
}) {
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useLocal<number[]>('marks:' + id, [])
  const pages = saved.filter((n) => Number.isInteger(n) && n > 0 && n <= length)
  const marked = pages.includes(page)
  const close = () => setOpen(false)
  return (
    <>
      <button
        className={'icon page-marks' + (marked ? ' marked' : '')}
        aria-label="Page bookmarks"
        title="Page bookmarks"
        onClick={() => setOpen(true)}
      >
        <BookMarked />
        {pages.length > 0 && <small>{pages.length > 99 ? '99+' : pages.length}</small>}
      </button>
      {open && (
        <Modal label="Page bookmarks" kind="marks-modal" close={close}>
          <Close close={close} />
          <h3>Page bookmarks</h3>
          <p>Saved in this browser for this book.</p>
          <button
            className={marked ? 'secondary' : 'primary'}
            onClick={() =>
              setSaved(marked ? pages.filter((n) => n !== page) : [...pages, page].sort((a, b) => a - b))
            }
          >
            {marked ? <BookmarkCheck /> : <BookmarkPlus />}
            {marked ? 'Remove bookmark from page ' : 'Bookmark page '}
            {page}
          </button>
          {pages.length > 0 && (
            <div className="mark-list">
              {pages.map((n) => (
                <button
                  key={n}
                  aria-current={page === n ? 'page' : undefined}
                  onClick={() => {
                    jump(n)
                    close()
                  }}
                >
                  Page {n} {n === page ? <small>Current page</small> : <ArrowRight />}
                </button>
              ))}
            </div>
          )}
        </Modal>
      )}
    </>
  )
}
function PdfReader({
  book,
  page,
  setPage,
  onReady,
}: {
  book: Book
  page: number
  setPage: Dispatch<SetStateAction<number>>
  onReady: (n: number) => void
}) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [zoom, setZoom] = useState(1)
  const [size, setSize] = useState(0)
  const [error, setError] = useState(false)
  const [loaded, setLoaded] = useState(0)
  const [attempt, retry] = useState(0)
  const [text, setText] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  const viewer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    let disposed = false,
      dispose = () => {}
    async function load() {
      const [module, { default: worker }] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ])
      if (disposed) return
      module.GlobalWorkerOptions.workerSrc = worker
      const job = book.drive
        ? (
            await openDrivePdf(
              module,
              '/api/pdf/' + book.id,
              controller,
              () => {
                if (!disposed) setError(true)
              },
              setLoaded,
            )
          ).job
        : module.getDocument({ url: pdfUrl(book) })
      if (disposed) {
        void job.destroy()
        return
      }
      dispose = () => {
        void job.destroy()
      }
      const doc = await job.promise
      if (!disposed) {
        setPage((n) => Math.min(doc.numPages, Math.max(1, n)))
        setPdf(doc)
        onReady(doc.numPages)
        if (book.drive) {
          try {
            localStorage.setItem('bookstore:length:' + readingKey(book), String(doc.numPages))
          } catch {
            /* Private browsing */
          }
        }
      }
    }
    load().catch(() => {
      if (!disposed) setError(true)
    })
    const observer = new ResizeObserver(([entry]) =>
      setSize(Math.min(entry.contentRect.width, Math.max(435, entry.contentRect.height / 1.495))),
    )
    observer.observe(viewer.current!)
    return () => {
      controller.abort()
      observer.disconnect()
      disposed = true
      dispose()
    }
  }, [book, onReady, setPage, attempt])
  useEffect(() => {
    if (!pdf || !size || error) return
    let disposed = false,
      cancel = () => {}
    async function show(doc: PDFDocumentProxy) {
      const p = await doc.getPage(page)
      if (disposed || !canvas.current) return
      const width = size * zoom,
        scale = (width * Math.min(devicePixelRatio || 1, 2)) / p.getViewport({ scale: 1 }).width
      const viewport = p.getViewport({ scale }),
        el = canvas.current
      el.width = Math.round(viewport.width)
      el.height = Math.round(viewport.height)
      el.style.width = width + 'px'
      const render = p.render({ canvas: el, viewport })
      cancel = () => render.cancel()
      await render.promise
      if (disposed) return
      viewer.current?.scrollTo(0, 0)
      const content = await p.getTextContent()
      if (!disposed) setText(content.items.map((t) => ('str' in t ? t.str : '')).join(' '))
    }
    show(pdf).catch(() => {
      if (!disposed) setError(true)
    })
    return () => {
      disposed = true
      cancel()
    }
  }, [pdf, page, zoom, size, error])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || !pdf || document.querySelector('.marks-modal[open]'))
        return
      if (e.key === 'ArrowLeft') setPage((p) => Math.max(1, p - 1))
      if (e.key === 'ArrowRight') setPage((p) => Math.min(pdf.numPages, p + 1))
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [pdf])
  return (
    <>
      {pdf && !error && (
        <progress
          className="pdf-progress"
          aria-label="Reading progress"
          value={page}
          max={pdf.numPages}
        />
      )}
      <div className="viewer" ref={viewer}>
        {error ? (
          <div className="empty">
            <h3>Couldn’t open this page</h3>
            <p>
              {book.drive
                ? 'Drive may be limiting downloads or the file may no longer be public. Try again or open it in Drive.'
                : 'Check your connection and try again.'}
            </p>
            <div className="actions">
              <button
                className="primary"
                onClick={() => {
                  setLoaded(0)
                  setError(false)
                  setPdf(null)
                  onReady(0)
                  retry((n) => n + 1)
                }}
              >
                Try again
              </button>
              <a
                className="secondary"
                href={book.drive ? driveUrl(book, 'view') : pdfUrl(book)}
                target="_blank"
                rel="noreferrer"
              >
                {book.drive ? 'Open in Drive' : 'Open PDF'}
              </a>
            </div>
          </div>
        ) : !pdf ? (
          <div className="loading" role="status">
            {loaded > 0 && loaded < 100 ? 'Loading PDF · ' + loaded + '%' : 'Opening book…'}
          </div>
        ) : (
          <canvas ref={canvas} aria-label={text} />
        )}
      </div>
      {pdf && !error && (
        <div className="reader-controls">
          <button
            className="icon"
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft />
          </button>
          <input
            type="number"
            aria-label="Page number"
            key={page}
            min={1}
            max={pdf.numPages}
            defaultValue={page}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
            onBlur={(e) => {
              const n = Math.min(Math.max(1, Math.round(Number(e.target.value) || page)), pdf.numPages)
              setPage(n)
              e.target.value = String(n)
            }}
          />
          <span> / {pdf.numPages}</span>
          <button
            className="icon"
            aria-label="Next page"
            disabled={page >= pdf.numPages}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight />
          </button>
          <span className="divider" />
          <button
            className="icon"
            aria-label="Zoom out"
            disabled={zoom <= 0.75}
            onClick={() => setZoom(zoom - 0.25)}
          >
            <Minus />
          </button>
          <button aria-label="Reset zoom" onClick={() => setZoom(1)}>
            {zoom * 100}%
          </button>
          <button
            className="icon"
            aria-label="Zoom in"
            disabled={zoom >= 2.5}
            onClick={() => setZoom(zoom + 0.25)}
          >
            <Plus />
          </button>
        </div>
      )}
    </>
  )
}
