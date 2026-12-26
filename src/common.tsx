import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Bookmark, Check, Download, X } from 'lucide-react'
import { coverUrl, pdfUrl, type Book } from './model'

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}
export async function request<T = unknown>(path: string, data?: unknown): Promise<T> {
  const res = await fetch(
    '/api/' + path,
    data === undefined
      ? {}
      : {
          method: 'POST',
          headers: data instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
          body: data instanceof FormData ? data : JSON.stringify(data),
          keepalive: path === 'download',
          signal: path === 'requests' ? AbortSignal.timeout(30000) : undefined,
        },
  )
  if (!res.headers.get('content-type')?.includes('application/json'))
    throw new Error('Could not reach the library service.')
  const result = await res.json()
  if (!res.ok) throw new ApiError(result.error || 'Request failed', res.status)
  return result
}
export function useLocal<T>(name: string, initial: T) {
  const key = 'bookstore:' + name
  const [value, set] = useState<T>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? 'null') ?? initial
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      /* private browsing */
    }
  }, [key, value])
  return [value, set] as const
}
export function Modal({
  children,
  close,
  label,
  kind = '',
}: {
  children: ReactNode
  close: () => void
  label: string
  kind?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      aria-label={label}
      className={kind}
      ref={ref}
      onCancel={(e) => {
        // Escape should dismiss just the topmost dialog, e.g. page bookmarks.
        e.stopPropagation()
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="inside">{children}</div>
    </dialog>
  )
}
export const Close = ({ close }: { close: () => void }) => (
  <button type="button" aria-label="Close" className="icon close" onClick={close}>
    <X />
  </button>
)
export function Cover({ book }: { book: Book }) {
  const url = coverUrl(book)
  const [bad, setBad] = useState('')
  return (
    <span className="cover">
      {url && url !== bad ? (
        <img src={url} alt="" onError={() => setBad(url)} loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <span className="title-cover">
          <small>BOOKSTORE</small>
          <b>{book.title}</b>
          <span>{book.author}</span>
        </span>
      )}
    </span>
  )
}
export function Save({
  saved,
  toggle,
  label = false,
}: {
  saved: boolean
  toggle: () => void
  label?: boolean
}) {
  const title = saved ? 'Remove from saved' : 'Save book'
  return (
    <button
      aria-label={title}
      title={title}
      aria-pressed={saved}
      className={'save ' + (label ? 'secondary' : 'icon')}
      onClick={toggle}
    >
      {label && saved ? <Check /> : <Bookmark fill={saved ? 'currentColor' : 'none'} />}
      {label && (saved ? 'Saved' : 'Save')}
    </button>
  )
}
export function DownloadBook({ book, compact = false }: { book: Book; compact?: boolean }) {
  return (
    <a
      className={compact ? 'icon' : 'secondary'}
      aria-label="Download PDF"
      title="Download PDF"
      href={pdfUrl(book)}
      download={book.drive ? undefined : book.title + '.pdf'}
      target={book.drive ? '_blank' : undefined}
      rel="noreferrer"
      onClick={() => {
        void request('download', { id: book.id }).catch(() => {})
      }}
    >
      <Download />
      {!compact && 'Download PDF'}
    </a>
  )
}
