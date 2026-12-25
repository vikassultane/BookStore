import { useEffect, useRef, useState } from 'react'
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
  Grid2x2,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  BookOpen,
  ArrowLeftRight,
  Zap,
  Check,
  Hand,
  LoaderCircle,
} from 'lucide-react'
import { openDrivePdf } from './drivePdf'
import { driveUrl, pdfUrl, readingKey, type Book } from './model'
import { Close, DownloadBook, Modal, Save, useLocal } from './common'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Effect } from './pageTurn'
import PageStage, { type Tone, type Turn } from './PageStage'
import PageNavigator from './PageNavigator'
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
  const [tone, setTone] = useLocal<Tone>('paper', 'natural')
  const [effect, setEffect] = useLocal<Effect>('turn', 'curl')
  const [focus, setFocus] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [settings, showSettings] = useState(false)
  const [browse, showBrowse] = useState(false)
  const turn = useRef<Turn | null>(null)
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [prefetch, setPrefetch] = useState(!book.drive)
  const [error, setError] = useState(false)
  const [loaded, setLoaded] = useState(0)
  const [attempt, retry] = useState(0)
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
      const source = book.drive
        ? await openDrivePdf(
            module,
            '/api/pdf/' + book.id,
            controller,
            () => {
              if (!disposed) setError(true)
            },
            setLoaded,
          )
        : { job: module.getDocument({ url: pdfUrl(book) }), length: 0 }
      const { job } = source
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
        setPrefetch(source.length <= 20 * 1024 * 1024)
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

    return () => {
      disposed = true
      controller.abort()
      dispose()
    }
  }, [book, setPage, attempt])

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (
        !pdf ||
        error ||
        e.target instanceof HTMLInputElement ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        document.querySelector('.reader dialog[open]')
      )
        return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        turn.current?.(e.key === 'ArrowRight' ? 1 : -1)
      }
      if (e.key.toLowerCase() === 'f' && !e.repeat) setFocus((current) => !current)
      if (e.key === 'Escape' && focus) {
        e.preventDefault()
        setFocus(false)
      }
    }
    addEventListener('keydown', keys)
    return () => removeEventListener('keydown', keys)
  }, [pdf, error, focus])

  const active = pdf && !error
  const actions = (
    <>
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
    </>
  )
  return (
    <Modal
      label={'Reading ' + book.title}
      kind={'reader' + (focus && active ? ' in-focus' : '')}
      close={close}
    >
      <div className="reader-top">
        <button className="icon" aria-label="Close reader" title="Close reader" onClick={close}>
          <X />
        </button>
        <div className="reader-name">
          <b title={book.title}>{book.title}</b>
          <small>{book.author}</small>
        </div>
        <div className="book-shortcuts">{actions}</div>
        {pdf && active && (
          <>
            <PageBookmarks id={readingKey(book)} page={page} length={pdf.numPages} jump={setPage} />
            <button
              className="icon"
              aria-label="Reading settings"
              title="Reading settings"
              onClick={() => showSettings(true)}
            >
              <SlidersHorizontal />
            </button>
            <button
              className="icon enter-focus"
              aria-label="Focus mode"
              title="Focus mode (F)"
              onClick={() => setFocus(true)}
            >
              <Maximize2 />
            </button>
          </>
        )}
      </div>
      {error ? (
        <div className="viewer">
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
                  setFocus(false)
                  showBrowse(false)
                  showSettings(false)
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
        </div>
      ) : !pdf ? (
        <div className="viewer opening" role="status">
          <LoaderCircle />
          {loaded > 0 && loaded < 100 ? 'Loading PDF · ' + loaded + '%' : 'Opening book…'}
        </div>
      ) : (
        <>
          <PageStage
            pdf={pdf}
            page={page}
            jump={setPage}
            zoom={zoom}
            setZoom={setZoom}
            tone={tone}
            effect={effect}
            turn={turn}
            fail={setError}
            prefetch={prefetch}
          />
          {focus && (
            <button
              className="exit-focus"
              aria-label="Exit focus mode"
              title="Exit focus mode (F)"
              onClick={() => setFocus(false)}
            >
              <Minimize2 />
              {page} / {pdf.numPages}
            </button>
          )}
          <ReaderControls
            page={page}
            total={pdf.numPages}
            jump={setPage}
            turn={(step) => turn.current?.(step)}
            zoom={zoom}
            setZoom={setZoom}
            browse={() => showBrowse(true)}
          />
          {browse && (
            <PageNavigator pdf={pdf} page={page} jump={setPage} close={() => showBrowse(false)} />
          )}
          {settings && (
            <Modal label="Reading settings" kind="reading-options" close={() => showSettings(false)}>
              <Close close={() => showSettings(false)} />
              <h3>Reading settings</h3>
              <h4>Paper</h4>
              <div className="reading-choice">
                {(['natural', 'warm', 'night'] as const).map((t) => (
                  <button key={t} aria-pressed={t === tone} onClick={() => setTone(t)}>
                    <span aria-hidden="true" className={'sample ' + t}>
                      Aa
                    </span>
                    {t === 'natural' ? 'White' : t === 'warm' ? 'Sepia' : 'Night'}
                    {t === tone && <Check />}
                  </button>
                ))}
              </div>
              <h4>Page turns</h4>
              <div className="reading-choice">
                {(['curl', 'slide', 'instant'] as const).map((mode) => (
                  <button key={mode} aria-pressed={mode === effect} onClick={() => setEffect(mode)}>
                    {mode === 'curl' ? <BookOpen /> : mode === 'slide' ? <ArrowLeftRight /> : <Zap />}
                    {mode === 'curl' ? 'Curl' : mode === 'slide' ? 'Slide' : 'Instant'}
                    {mode === effect && <Check />}
                  </button>
                ))}
              </div>
              <p className="motion-notice">Your device has reduced motion on. Pages turn instantly.</p>
              <div className="turn-instructions">
                <Hand />
                <p>
                  Swipe left for the next page or right to go back. Double-tap to zoom in and drag to
                  read. Double-tap again to return to 100%.
                </p>
              </div>
              <div className="mobile-shortcuts">
                <b>Book actions</b>
                {actions}
              </div>
              <button className="primary" onClick={() => showSettings(false)}>
                Done
              </button>
            </Modal>
          )}
        </>
      )}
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

function ReaderControls({
  page,
  total,
  jump,
  turn,
  zoom,
  setZoom,
  browse,
}: {
  page: number
  total: number
  jump: (n: number) => void
  turn: Turn
  zoom: number
  setZoom: (n: number) => void
  browse: () => void
}) {
  const [preview, setPreview] = useState<number | null>(null)
  const dragging = useRef(false)
  const display = preview ?? page
  const ratio = (display - 1) / Math.max(1, total - 1)
  const finish = (el: HTMLInputElement) => {
    if (!dragging.current) return
    dragging.current = false
    jump(Number(el.value))
    setPreview(null)
  }
  return (
    <div className="reader-footer">
      <div className="scrub-track">
        {preview !== null && (
          <output style={{ left: 'clamp(48px,' + ratio * 100 + '%,100% - 48px)' }}>
            Page {preview}
          </output>
        )}
        <input
          type="range"
          aria-label="Reading progress"
          min={1}
          max={total}
          value={display}
          disabled={total === 1}
          aria-valuetext={'Page ' + display + ' of ' + total}
          style={{
            background:
              'linear-gradient(to right, var(--accent) ' +
              ratio * 100 +
              '%,var(--line) ' +
              ratio * 100 +
              '%) center / 100% 4px no-repeat',
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            dragging.current = true
          }}
          onPointerUp={(e) => finish(e.currentTarget)}
          onPointerCancel={() => {
            dragging.current = false
            setPreview(null)
          }}
          onLostPointerCapture={(e) => finish(e.currentTarget)}
          onChange={(e) =>
            dragging.current ? setPreview(Number(e.target.value)) : jump(Number(e.target.value))
          }
        />
      </div>
      <div className="reader-controls">
        <button className="browse-pages" aria-label="Browse pages" title="Browse pages" onClick={browse}>
          <Grid2x2 />
          <span>Pages</span>
        </button>
        <div className="page-stepper">
          <button
            className="icon"
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => turn(-1)}
          >
            <ChevronLeft />
          </button>
          <div className="page-index">
            <input
              type="number"
              inputMode="numeric"
              aria-label="Page number"
              key={page}
              min={1}
              max={total}
              defaultValue={page}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
              onBlur={(e) => {
                const n = Math.min(Math.max(1, Math.round(Number(e.target.value) || page)), total)
                jump(n)
                e.target.value = String(n)
              }}
            />
            <span>/ {total}</span>
          </div>
          <button
            className="icon"
            aria-label="Next page"
            disabled={page >= total}
            onClick={() => turn(1)}
          >
            <ChevronRight />
          </button>
        </div>
        <div className="reader-zoom">
          <button
            className="icon"
            aria-label="Zoom out"
            disabled={zoom <= 0.75}
            onClick={() => setZoom(zoom - 0.25)}
          >
            <Minus />
          </button>
          <button aria-label="Reset zoom" title="Reset zoom" onClick={() => setZoom(1)}>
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
      </div>
    </div>
  )
}
