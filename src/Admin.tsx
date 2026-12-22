import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  Check,
  Edit3,
  ExternalLink,
  FolderOpen,
  LibraryBig,
  ListPlus,
  LockKeyhole,
  LogOut,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { ApiError, Close, Cover, Modal, request } from './common'
import { driveLink, driveUrl, type Book, type Dashboard, type Catalog } from './model'
import { openDrivePdf } from './drivePdf'
import { compress, encodeCover } from './cover'
import './admin.css'
import Inbox from './Inbox'

const pages = ['Books', 'Requests', 'Categories', 'Activity'] as const
type Page = (typeof pages)[number]
type FormMode = Book | 'single' | 'bulk'
type Send = (action: string, data: unknown) => Promise<void>
const errorMessage = (e: unknown) =>
  e instanceof Error ? e.message : 'Unable to save. Please try again.'
export default function Admin({ catalog, refresh }: { catalog: Catalog; refresh: () => Promise<void> }) {
  const [session, setSession] = useState<Dashboard | null | undefined>()
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [page, setPage] = useState<Page>('Books')
  const [form, setForm] = useState<FormMode>()
  const [remove, setRemove] = useState<Book>()
  const [editCat, edit] = useState('')
  const updateCount = useCallback((newCount: number) => {
    setSession((s) => (s && newCount !== s.newCount ? { ...s, newCount } : s))
  }, [])
  const expired = useCallback(() => {
    setSession(null)
    setError('Your session expired. Sign in to continue.')
  }, [])
  const load = async () => {
    try {
      setSession(await request<Dashboard>('admin'))
    } catch (e) {
      setSession(null)
      if (!(e instanceof ApiError && e.status === 401)) setError(errorMessage(e))
    }
  }
  useEffect(() => {
    void load()
  }, [])
  const signIn = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    const key = new FormData(e.currentTarget).get('key')
    try {
      await request('login', { key })
      await load()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  const send: Send = async (action, data) => {
    setError('')
    setBusy(true)
    setStatus('')
    try {
      await request(action, data)
      setForm(undefined)
      setRemove(undefined)
      edit('')
      if (action === 'logout') {
        setSession(null)
        return
      }
      await Promise.all([refresh(), load()])
      if (action === 'save') {
        setQ('')
        setPage('Books')
      }
      setStatus(
        action === 'save'
          ? 'Library updated.'
          : action === 'remove'
            ? 'Removed from the catalog.'
            : 'Categories updated.',
      )
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setSession(null)
        setForm(undefined)
        setRemove(undefined)
      }
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  const close = () => {
    if (!busy) {
      setError('')
      setForm(undefined)
      setRemove(undefined)
    }
  }
  const warning = error ? (
    <div className="warning" role="alert">
      <AlertCircle />
      {error}
    </div>
  ) : null
  if (session === undefined) return <div className="loading">Checking session…</div>
  if (!session)
    return (
      <form className="admin login" onSubmit={signIn}>
        <LockKeyhole />
        <h2>Admin sign in</h2>
        <p>Manage books, requests and categories with your private admin key.</p>
        <label className="field">
          Admin key
          <input type="password" name="key" required autoComplete="current-password" />
        </label>
        {warning}
        <button disabled={busy} className="primary">
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    )
  const { books, categories } = catalog
  const drive = books.filter((b) => b.drive)
  const hosted = books.filter((b) => !b.drive && !b.catalogOnly)
  const size = hosted.reduce((sum, b) => sum + (b.size || 0), 0)
  const filtered = books.filter((b) =>
    (b.title + ' ' + b.author + ' ' + b.category).toLowerCase().includes(q.toLowerCase()),
  )
  const open = (entry: FormMode) => {
    setError('')
    setStatus('')
    setForm(entry)
  }
  return (
    <div className="admin">
      <div className="admin-bar">
        <h2>Library admin</h2>
        <button className="secondary" disabled={busy} onClick={() => send('logout', {})}>
          <LogOut />
          Sign out
        </button>
      </div>
      <div className="stats">
        <div>
          <span>Catalog entries</span>
          <strong>{books.length}</strong>
          <small>
            {hosted.length} uploaded · {drive.length} Drive links
          </small>
        </div>
        <div>
          <span>Download clicks</span>
          <strong>{books.reduce((a, b) => a + b.downloads, 0)}</strong>
          <small>Across published titles</small>
        </div>
        <div>
          <span>Direct PDF storage</span>
          <strong>
            {size >= 1000 ? (size / 1000).toFixed(2) + ' GB' : Number(size.toFixed(2)) + ' MB'}
          </strong>
          <small>Google Drive links use separate storage</small>
        </div>
      </div>
      <div className="tabs admin-tabs" role="group" aria-label="Library management">
        {pages.map((p) => (
          <button
            aria-pressed={page === p}
            key={p}
            onClick={() => {
              setPage(p)
              setStatus('')
              setError('')
            }}
          >
            {p}
            {p === 'Requests' && session.newCount > 0 && (
              <span
                className="inbox-count"
                aria-hidden="true"
                title={session.newCount + ' new requests'}
              >
                {session.newCount > 99 ? '99+' : session.newCount}
              </span>
            )}
          </button>
        ))}
      </div>
      {page === 'Books' && (
        <div className="admin-bar book-tools">
          <input
            type="search"
            className="box-input"
            aria-label="Find a book"
            placeholder="Find a book"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="actions">
            {session.folder && (
              <a className="secondary" target="_blank" href={session.folder} rel="noreferrer">
                <FolderOpen />
                Drive folder
                <ExternalLink />
              </a>
            )}
            <button className="secondary" onClick={() => open('bulk')}>
              <ListPlus />
              Bulk add
            </button>
            <button className="primary" onClick={() => open('single')}>
              <Plus />
              Add book
            </button>
          </div>
        </div>
      )}
      {status && (
        <div className="success" role="status">
          <Check />
          {status}
        </div>
      )}
      {!form && !remove && warning}
      {page === 'Books' ? (
        <div className="entries">
          {filtered.map((b) => (
            <div className="entry" key={b.id}>
              <Cover book={b} />
              <div className="item-title">
                <b>{b.title}</b>
                <small>
                  {b.author} · {b.category}
                  {b.featured ? ' · Featured' : ''}
                </small>
              </div>
              <small>
                {b.drive ? 'Drive' : b.catalogOnly ? 'Catalog only' : 'Uploaded'} · {b.downloads} clicks
              </small>
              <button className="icon" aria-label={'Edit ' + b.title} onClick={() => open(b)}>
                <Edit3 />
              </button>
              <button
                className="icon danger"
                aria-label={'Remove ' + b.title}
                onClick={() => {
                  setError('')
                  setRemove(b)
                }}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          {!filtered.length && (
            <div className="empty">
              <LibraryBig />
              No books found.
            </div>
          )}
        </div>
      ) : page === 'Requests' ? (
        <Inbox updateCount={updateCount} expired={expired} />
      ) : page === 'Categories' ? (
        <>
          <form
            className="cat-form actions"
            key={editCat}
            onSubmit={(e) => {
              e.preventDefault()
              const v = new FormData(e.currentTarget).get('name')
              void send('category', editCat ? { name: editCat, next: v } : { name: v })
              e.currentTarget.reset()
            }}
          >
            <input
              aria-label="Category name"
              name="name"
              placeholder="Category name"
              className="box-input"
              required
              maxLength={45}
              defaultValue={editCat}
            />
            <button className="primary" disabled={busy}>
              {editCat ? 'Rename' : 'Add category'}
            </button>
            {editCat && (
              <button type="button" className="icon" aria-label="Cancel" onClick={() => edit('')}>
                <X />
              </button>
            )}
          </form>
          {categories.map((name) => {
            const count = books.filter((b) => b.category === name).length
            return (
              <div key={name} className="entry">
                <div className="item-title">{name}</div>
                <small>{count} books</small>
                <button className="icon" aria-label={'Rename ' + name} onClick={() => edit(name)}>
                  <Edit3 />
                </button>
                <button
                  className="icon danger"
                  disabled={!!count || busy}
                  aria-label={'Remove ' + name}
                  onClick={() => {
                    if (confirm('Remove the empty category “' + name + '”?'))
                      void send('category', { name, remove: true })
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            )
          })}
        </>
      ) : (
        session.activity.map(({ entry, time }, i) => (
          <div key={i} className="entry">
            <span className="item-title">{entry}</span>
            <small>{new Date(time).toLocaleString()}</small>
          </div>
        ))
      )}
      {form && (
        <Modal label="Book editor" kind="editor" close={close}>
          <Close close={close} />
          <Editor
            mode={form}
            categories={categories}
            folder={session.folder}
            send={send}
            busy={busy}
            error={error}
          />
        </Modal>
      )}
      {remove && (
        <Modal label="Remove book" close={close}>
          <Close close={close} />
          <h3>Remove this book?</h3>
          <p>
            “{remove.title}” will be removed from the library.{' '}
            {!remove.drive && !remove.catalogOnly ? 'The uploaded PDF will also be deleted.' : ''} Your
            Drive files will stay untouched.
          </p>
          {warning}
          <div className="actions">
            <button className="secondary" onClick={close}>
              Cancel
            </button>
            <button
              className="primary remove"
              disabled={busy}
              onClick={() => send('remove', { id: remove.id })}
            >
              Remove book
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

async function firstPage(file: File) {
  if (file.type !== 'application/pdf' || file.size > 20 * 1024 * 1024)
    throw Error('Choose a PDF up to 20 MiB or add it through Drive.')
  const [module, { default: worker }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  module.GlobalWorkerOptions.workerSrc = worker
  const task = module.getDocument({ data: await file.arrayBuffer() })
  try {
    const pdf = await task.promise
    const page = await pdf.getPage(1),
      base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: Math.min(440 / base.width, 660 / base.height) })
    const canvas = document.createElement('canvas')
    canvas.width = viewport.width
    canvas.height = viewport.height
    await page.render({ canvas, viewport }).promise
    return { pages: pdf.numPages, cover: await encodeCover(canvas) }
  } catch {
    throw Error('Could not read this PDF. Use a complete, unencrypted file.')
  } finally {
    await task.destroy()
  }
}

function Editor({
  mode,
  categories,
  folder,
  busy,
  error,
  send,
}: {
  mode: FormMode
  categories: string[]
  folder: string
  busy: boolean
  error: string
  send: Send
}) {
  const book = typeof mode === 'object' ? mode : null
  const bulk = mode === 'bulk'
  const [direct, setDirect] = useState(!book && !bulk)
  const [link, setLink] = useState(book?.drive ? driveUrl(book, 'view') : '')
  const [issue, setIssue] = useState('')
  const [processing, process] = useState(false)
  const drive = driveLink(link)
  const [checking, setChecking] = useState(false)
  const [report, setReport] = useState('')
  const [pages, setPages] = useState(String(book?.pages ?? ''))
  const [size, setSize] = useState(String(book?.size ?? ''))
  async function checkPdf() {
    if (!drive) return
    setChecking(true)
    setReport('')
    setIssue('')
    const controller = new AbortController()
    try {
      const [module, { default: worker }] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ])
      module.GlobalWorkerOptions.workerSrc = worker
      const { job, length } = await openDrivePdf(
        module,
        '/api/drive-preview?' + new URLSearchParams({ link: driveUrl(drive, 'view') }),
        controller,
        () => {},
        (progress) => setReport('Checking PDF · ' + progress + '%'),
      )
      try {
        const doc = await job.promise
        await doc.getPage(1)
        const mb = Math.max(0.001, Number((length / 1000000).toFixed(3)))
        setPages(String(doc.numPages))
        setSize(String(mb))
        setReport('Reader ready · ' + doc.numPages + ' pages · ' + mb + ' MB')
      } finally {
        await job.destroy()
      }
    } catch {
      setReport('')
      setIssue(
        'Could not read this PDF. Check the Drive link, public viewing and download permissions, then try again.',
      )
    } finally {
      controller.abort()
      setChecking(false)
    }
  }
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setIssue('')
    if (checking) return
    process(true)
    const fd = new FormData(e.currentTarget)
    try {
      if (bulk) {
        const rows = String(fd.get('rows'))
          .trim()
          .split(/\r?\n/)
          .filter((s) => s.trim())
        const books = rows.map((row, index) => {
          const [title, author, category, link, language, year, size, ...extra] = row
            .split(/\t|\|/)
            .map((v) => v.trim())
          if (!title || !author || !category || !link || !driveLink(link) || extra.length)
            throw Error('Check the fields and Drive link in row ' + (index + 1) + '.')
          return { title, author, category, link, language, year, size }
        })
        await send('save', { books, confirmed: fd.has('confirmed') })
      } else {
        const file = fd.get('cover') as File
        const pdf = fd.get('pdf') as File | null
        const extracted = direct && pdf?.size ? await firstPage(pdf) : null
        const cover = file?.size ? await compress(file) : extracted?.cover
        fd.delete('pdf')
        const info = {
          ...Object.fromEntries(fd),
          cover,
          featured: fd.has('featured'),
          confirmed: fd.has('confirmed'),
          id: book?.id,
          pages: extracted?.pages || fd.get('pages'),
        }
        if (direct && pdf) {
          const multipart = new FormData()
          multipart.append('details', JSON.stringify(info))
          multipart.append('pdf', pdf)
          await send('save', multipart)
        } else await send('save', info)
      }
    } catch (e) {
      setIssue(errorMessage(e))
    } finally {
      process(false)
    }
  }
  return (
    <form onSubmit={submit}>
      <h2>{book ? 'Edit book' : bulk ? 'Bulk add' : 'Add a book'}</h2>
      {!book && !bulk && (
        <div className="tabs source">
          <button
            type="button"
            aria-pressed={direct}
            disabled={checking}
            onClick={() => setDirect(true)}
          >
            Upload PDF
          </button>
          <button type="button" aria-pressed={!direct} onClick={() => setDirect(false)}>
            Google Drive
          </button>
        </div>
      )}
      {direct ? (
        <label className="field">
          PDF file
          <input type="file" name="pdf" accept="application/pdf" required />
          <small>
            Up to 20 MiB. The first page becomes the cover automatically. Use Drive for larger
            collections.
          </small>
        </label>
      ) : !book || book.drive ? (
        <p>
          Upload PDFs to your{' '}
          <a href={folder} target="_blank" rel="noreferrer">
            Drive folder
          </a>
          . For each PDF, choose Share → Anyone with the link → Viewer. Copy its link below.
        </p>
      ) : (
        <p>
          {book.catalogOnly ? 'Catalog entry without a PDF.' : 'This PDF is hosted on the library site.'}
        </p>
      )}
      {bulk ? (
        <>
          <label className="field">
            Book list · up to 20
            <textarea
              name="rows"
              rows={7}
              required
              placeholder="Title | Author | Category | Drive URL"
            />
          </label>
          <p>
            Paste one book per line with tabs or vertical bars. After the Drive link, you can add
            language, year and size in MB. Edit a book later to add its cover.
          </p>
        </>
      ) : (
        <>
          {!direct && (!book || book.drive) && (
            <div className="field">
              <label htmlFor="drive-link">Google Drive PDF link</label>
              <input
                type="url"
                id="drive-link"
                disabled={checking}
                name="link"
                placeholder="https://drive.google.com/file/d/…"
                required
                value={link}
                onChange={(e) => {
                  setLink(e.target.value)
                  setReport('')
                  setIssue('')
                  setPages('')
                  setSize('')
                }}
              />
              {drive ? (
                <>
                  <div className="actions">
                    <button
                      type="button"
                      className="secondary"
                      disabled={checking || busy || processing}
                      onClick={checkPdf}
                    >
                      {checking ? 'Checking…' : 'Check PDF'}
                    </button>
                    <a target="_blank" href={driveUrl(drive, 'view')} rel="noreferrer">
                      Open in Drive ↗
                    </a>
                  </div>
                  <small role="status">
                    {report || 'Check the link to fill in the page count and file size.'}
                  </small>
                </>
              ) : (
                link && <small>Paste a link to one PDF in the folder.</small>
              )}
            </div>
          )}
          <div className="pairs">
            <label className="field">
              Title
              <input name="title" maxLength={180} required defaultValue={book?.title} />
            </label>
            <label className="field">
              Author
              <input name="author" maxLength={110} required defaultValue={book?.author} />
            </label>
            <label className="field">
              Category
              <input
                name="category"
                maxLength={45}
                required
                defaultValue={book?.category}
                list="category-list"
                placeholder="Choose or type a category"
              />
              <datalist id="category-list">
                {categories.map((c) => (
                  <option value={c} key={c} />
                ))}
              </datalist>
            </label>
            <label className="field">
              Language
              <input
                name="language"
                required
                maxLength={40}
                defaultValue={book?.language || 'English'}
              />
            </label>
            <label className="field">
              Publication year
              <input name="year" type="number" min={1} max={9999} defaultValue={book?.year ?? ''} />
            </label>
            {!direct && (!book || book.drive) && (
              <label className="field">
                PDF size in MB
                <input
                  name="size"
                  type="number"
                  min={0.001}
                  step="any"
                  value={size}
                  onChange={(e) => setSize(e.target.value)}
                />
              </label>
            )}
          </div>
          <div className="pairs">
            {!direct && (
              <label className="field">
                Pages
                <input
                  name="pages"
                  type="number"
                  min="1"
                  max="99999"
                  value={pages}
                  onChange={(e) => setPages(e.target.value)}
                />
              </label>
            )}
            <label className="field">
              Reference price
              <input name="price" placeholder="₹250" maxLength={22} defaultValue={book?.price ?? ''} />
            </label>
            <label className="field">
              Price type
              <select name="priceLabel" defaultValue={book?.priceLabel || 'Print price'}>
                {['Print price', 'Print MRP', 'Paperback', 'Hardcover', 'Original price'].map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Price source
              <input
                type="url"
                name="priceSource"
                defaultValue={book?.priceSource ?? ''}
                placeholder="https://…"
              />
            </label>
          </div>
          <label className="field">
            Description
            <textarea name="description" rows={3} maxLength={1400} defaultValue={book?.description} />
          </label>
          <label className="field">
            Cover image · optional
            <input name="cover" type="file" accept="image/jpeg,image/webp,image/png" />
          </label>
        </>
      )}
      {(!book || (book.drive && (book.drive !== drive?.drive || book.resource !== drive?.resource))) && (
        <label className="check">
          <input name="confirmed" type="checkbox" required />I have permission to make these PDFs
          publicly readable and downloadable.
        </label>
      )}
      {(issue || error) && (
        <div role="alert" className="warning">
          {issue || error}
        </div>
      )}
      <button
        className="primary"
        disabled={
          checking ||
          processing ||
          busy ||
          (!direct && !bulk && (!book || book.drive !== null) && !drive)
        }
      >
        {processing ? 'Saving…' : book ? 'Save changes' : bulk ? 'Publish books' : 'Publish book'}
      </button>
    </form>
  )
}
