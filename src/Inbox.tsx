import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Inbox as InboxIcon,
  RefreshCw,
  Search,
  UserRound,
} from 'lucide-react'
import { ApiError, Close, Modal, request } from './common'
import './inbox.css'

const labels = { new: 'New', reviewing: 'Reviewing', fulfilled: 'Fulfilled', closed: 'Closed' }
type Status = keyof typeof labels
type BookRequest = {
  id: string
  title: string
  author: string
  requester: string
  hasCover: boolean
  created: number
  status: Status
}
type Listing = { requests: BookRequest[]; total: number; newCount: number }
const options = Object.entries(labels).map(([key, name]) => (
  <option key={key} value={key}>
    {name}
  </option>
))
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const pageSize = 20
const coverPath = (entry: BookRequest) => '/api/requests/' + encodeURIComponent(entry.id) + '/cover'
const message = (e: unknown) => (e instanceof Error ? e.message : 'Please try again.')
const expiredSession = (e: unknown) => e instanceof ApiError && e.status === 401

export default function Inbox({
  updateCount,
  expired,
}: {
  updateCount: (n: number) => void
  expired: () => void
}) {
  const [q, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [revision, refresh] = useState(0)
  const [listing, setListing] = useState<Listing>()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [loadError, setError] = useState('')
  const [statusError, setStatusError] = useState('')
  const error = loadError || statusError
  const [preview, setPreview] = useState<BookRequest>()
  const results = useRef<HTMLDivElement>(null)
  const busy = loading || saving
  const totalPages = Math.ceil((listing?.total ?? 0) / pageSize)
  const filtered = q.trim() || status !== 'all'

  useEffect(() => {
    if (saving) return
    let active = true,
      pending = false
    setLoading(true)
    setError('')
    async function load(background = false) {
      if (pending) return
      pending = true
      try {
        const params = new URLSearchParams({ q: q.trim(), status, page: String(page) })
        const result = await request<Listing>('requests?' + params)
        if (!active) return
        updateCount(result.newCount)
        // A status change can move the last request off a filtered page.
        const lastPage = Math.max(1, Math.ceil(result.total / pageSize))
        if (page > lastPage) {
          setPage(lastPage)
          return
        }
        setListing(result)
        setError('')
      } catch (e) {
        if (!active) return
        if (expiredSession(e)) return expired()
        if (!background) setListing(undefined)
        setError(message(e))
      } finally {
        pending = false
        if (active) setLoading(false)
      }
    }
    const timer = window.setTimeout(() => void load(), q.trim() ? 250 : 0)
    const update = () => {
      if (!document.hidden && !document.querySelector('dialog[open]')) void load(true)
    }
    const poll = window.setInterval(update, 30000)
    document.addEventListener('visibilitychange', update)
    return () => {
      active = false
      window.clearTimeout(timer)
      window.clearInterval(poll)
      document.removeEventListener('visibilitychange', update)
    }
  }, [q, status, page, revision, saving, updateCount, expired])

  async function changeStatus(id: string, next: Status) {
    setSaving(true)
    setStatusError('')
    setError('')
    setNotice('')
    try {
      await request('requests/status', { id, status: next })
      setLoading(true)
      setNotice('Status updated to ' + labels[next] + '.')
    } catch (e) {
      if (expiredSession(e)) return expired()
      setStatusError('Could not update this request. ' + message(e))
    } finally {
      setSaving(false)
    }
  }
  function reload() {
    setStatusError('')
    setNotice('')
    refresh((n) => n + 1)
  }
  function firstPage() {
    setStatusError('')
    setPage(1)
    setNotice('')
  }
  function turnPage(next: number) {
    setNotice('')
    setPage(next)
    results.current?.focus({ preventScroll: true })
    results.current?.scrollIntoView({ block: 'start' })
  }
  const close = () => setPreview(undefined)

  return (
    <section className="inbox" aria-label="Book requests">
      <div className="inbox-tools">
        <label className="search">
          <Search />
          <input
            aria-label="Search requests"
            type="search"
            value={q}
            maxLength={180}
            placeholder="Book, author or requester"
            onChange={(e) => {
              setQuery(e.target.value)
              firstPage()
            }}
          />
        </label>
        <div className="inbox-select">
          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value)
              firstPage()
            }}
          >
            <option value="all">All statuses</option>
            {options}
          </select>
          <ChevronDown />
        </div>
        <button
          className="secondary"
          disabled={busy}
          aria-label="Refresh requests"
          title="Refresh requests"
          onClick={reload}
        >
          <RefreshCw /> Refresh
        </button>
      </div>
      <div className="inbox-meta" role="status" ref={results} tabIndex={-1}>
        {loading
          ? 'Loading requests…'
          : saving
            ? 'Updating status…'
            : listing && (
                <span>
                  {listing.total} {listing.total === 1 ? 'request' : 'requests'} · {listing.newCount} new
                  {filtered ? ' overall' : ''}
                </span>
              )}
        {notice && !busy && (
          <span className="inbox-saved">
            <Check />
            {notice}
          </span>
        )}
      </div>
      {error && (
        <div className="warning" role="alert">
          <AlertCircle />
          {error}
          <button className="secondary" disabled={busy} onClick={reload}>
            Reload
          </button>
        </div>
      )}
      <div aria-busy={busy}>
        {listing?.requests.map((entry) => (
          <article className="inbox-item" key={entry.id}>
            {entry.hasCover ? (
              <button
                className="inbox-thumb"
                aria-label={'View cover for ' + entry.title}
                title="View cover"
                onClick={() => setPreview(entry)}
              >
                <img src={coverPath(entry)} loading="lazy" alt="" />
              </button>
            ) : (
              <span className="inbox-thumb" aria-hidden="true">
                <BookOpen />
              </span>
            )}
            <div className="inbox-title">
              <b dir="auto">{entry.title}</b>
              {entry.author && <small dir="auto">{entry.author}</small>}
            </div>
            <div className="inbox-by">
              <span>
                <UserRound aria-label="Requested by" />
                <bdi>{entry.requester}</bdi>
              </span>
              <time dateTime={new Date(entry.created).toISOString()}>
                {dateFormat.format(entry.created)}
              </time>
            </div>
            <div className="inbox-select" data-status={entry.status}>
              <select
                aria-label={'Status for ' + entry.title}
                disabled={busy}
                value={entry.status}
                onChange={(e) => void changeStatus(entry.id, e.target.value as Status)}
              >
                {options}
              </select>
              <ChevronDown />
            </div>
          </article>
        ))}
      </div>
      {listing?.total === 0 && !busy && (
        <div className="empty">
          <InboxIcon />
          <h3>{filtered ? 'No matching requests' : 'No requests yet'}</h3>
          {filtered ? (
            <button
              className="secondary"
              onClick={() => {
                setQuery('')
                setStatus('all')
                firstPage()
              }}
            >
              Clear filters
            </button>
          ) : (
            <span>Book requests from readers will appear here.</span>
          )}
        </div>
      )}
      {totalPages > 1 && (
        <div className="inbox-pages">
          <button
            className="secondary"
            aria-label="Previous page"
            disabled={busy || page <= 1}
            onClick={() => turnPage(page - 1)}
          >
            <ChevronLeft />
          </button>
          <span>
            Page {page} of {totalPages}
          </span>
          <button
            className="secondary"
            aria-label="Next page"
            disabled={busy || page >= totalPages}
            onClick={() => turnPage(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
      {preview && (
        <Modal label="Request cover" kind="inbox-preview" close={close}>
          <Close close={close} />
          <h3 dir="auto">{preview.title}</h3>
          {preview.author && <small dir="auto">{preview.author}</small>}
          <img src={coverPath(preview)} alt={'Submitted cover for ' + preview.title} />
        </Modal>
      )}
    </section>
  )
}
