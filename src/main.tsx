import { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  BookPlus,
  ArrowUpRight,
  Plus,
  ArrowRight,
  Bookmark,
  ChevronDown,
  Search,
  X,
  Moon,
  Sun,
  LayoutGrid,
  List,
  SlidersHorizontal,
  GraduationCap,
  Cpu,
  Network,
  Microscope,
  Brain,
  ShieldCheck,
  Landmark,
  FileText,
  ExternalLink,
  LibraryBig,
  ArrowLeft,
  Check,
  Layers,
  Globe2,
  History,
  Clock3,
  BookOpenCheck,
  type LucideIcon,
} from 'lucide-react'
import { type Book, type Catalog } from './model'
import { Cover, Close, DownloadBook, Modal, Save, request, useLocal } from './common'
import './style.css'
import BookRequest from './BookRequest'

const Reader = lazy(() => import('./Reader'))
const Admin = lazy(() => import('./Admin'))
const byName = (a: string, b: string) => a.localeCompare(b)
const icons: Record<string, LucideIcon> = {
  'Computer Science': Cpu,
  'Information Technology': Network,
  Engineering: Cpu,
  Research: Microscope,
  Cybersecurity: ShieldCheck,
  Psychology: Brain,
  Philosophy: Landmark,
}
const sorts = ['Recently added', 'Most popular', 'Title A–Z', 'Author A–Z']
const getRoute = () => (['/library', '/recent'].includes(location.pathname) ? location.pathname : '/')
const sortCategories = (names: string[]) => [
  ...new Set([...Object.keys(icons).filter((x) => names.includes(x)), ...names]),
]
const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’.]/g, '')
const distinct = (items: string[]) => Array.from(new Set(items)).sort(byName)

function App() {
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [error, setError] = useState('')
  const [route, setRoute] = useState(getRoute)
  const [dark, setDark] = useLocal('dark', false)
  const [saved, setSaved] = useLocal<string[]>('saved', [])
  const [recent, setRecent] = useLocal<string[]>('recent', [])
  const [filter, setFilter] = useState({ author: '', language: '' })
  const [showFilter, setShowFilter] = useState(false)
  const [category, select] = useState('')
  const [sort, setSort] = useState(sorts[0])
  const [layout, setLayout] = useLocal('layout', 'grid')
  const [search, setSearch] = useState('')
  const [requestTitle, setRequestTitle] = useState<string | null>(null)
  const [details, showDetails] = useState<Book | null>(null)
  const [reading, setReading] = useState<Book | null>(null)
  const [admin, setAdmin] = useState(false)
  const [available, setAvailable] = useState(false)
  const taps = useRef<number[]>([])
  function pressBook() {
    const t = performance.now()
    taps.current = [...taps.current.filter((x) => t - x < 1600), t]
    if (taps.current.length >= 3) {
      taps.current = []
      setMenu('')
      setAdmin(true)
      window.scrollTo(0, 0)
    } else setMenu((value) => (value === 'user' ? '' : 'user'))
  }
  const [menu, setMenu] = useState('')
  const [limit, setLimit] = useState(24)
  const [toast, setToast] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const library = route === '/library' || route === '/recent'
  const activeFilters = Number(!!filter.author) + Number(!!filter.language)
  const refresh = useCallback(async () => {
    setError('')
    try {
      setCatalog(await request<Catalog>('catalog'))
    } catch {
      setError('We couldn’t load the library. Check your connection and try again.')
    }
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(''), 2400)
      return () => clearTimeout(timer)
    }
  }, [toast])
  useEffect(() => {
    if (getRoute() === '/' && location.pathname !== '/') history.replaceState({}, '', '/')
    const outside = (e: Event) => {
      if (!(e.target as Element)?.closest('.book-trigger')) taps.current = []

      if (!(e.target as Element)?.closest('.dropdown')) setMenu('')
    }
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenu('')
        return
      }
      if (
        e.key === '/' &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !document.querySelector('dialog') &&
        !(e.target as HTMLElement).matches('input,textarea,select') &&
        searchRef.current
      ) {
        e.preventDefault()
        searchRef.current.focus()
      }
    }
    const pop = () => {
      setRoute(getRoute())
      reset()
      setReading(null)
      showDetails(null)
      setShowFilter(false)
    }
    addEventListener('popstate', pop)
    addEventListener('pointerdown', outside)
    addEventListener('keydown', keys)
    return () => {
      removeEventListener('popstate', pop)
      removeEventListener('pointerdown', outside)
      removeEventListener('keydown', keys)
    }
  }, [])
  useEffect(() => setLimit(24), [category, sort, search, filter, route, available])
  const reset = () => {
    setAdmin(false)
    setRequestTitle(null)
    setAvailable(false)
    setFilter({ author: '', language: '' })
    setSearch('')
    select('')
    setMenu('')
    setSort(sorts[0])
  }
  const go = (path: string, cat = '') => {
    if (route !== path) history.pushState({}, '', path)
    reset()
    select(cat)
    setRoute(path)
    window.scrollTo(0, 0)
    if (cat)
      requestAnimationFrame(() =>
        document.getElementById('browse')?.scrollIntoView({ behavior: 'smooth' }),
      )
  }
  function toggle(id: string) {
    const had = saved.includes(id)
    setSaved(had ? saved.filter((x) => x !== id) : [id, ...saved])
    setToast(had ? 'Removed from My Library' : 'Saved to My Library')
  }
  function read(book: Book) {
    if (book.catalogOnly) return
    showDetails(null)
    setReading(book)
    setRecent([book.id, ...recent.filter((id) => id !== book.id)].slice(0, 100))
  }
  const books = catalog?.books ?? []
  const categories = useMemo(() => sortCategories(catalog?.categories ?? []), [catalog])
  const visible = useMemo(() => {
    const shelf = route === '/recent' ? recent : saved
    const words = normalize(search).trim().split(/\s+/)
    const found = books.filter(
      (b) =>
        (!library || shelf.includes(b.id)) &&
        (!category || category === b.category) &&
        (!available || !b.catalogOnly) &&
        (!filter.author || b.author === filter.author) &&
        (!filter.language || b.language === filter.language) &&
        words.every((w) =>
          normalize(
            [b.title, b.author, b.category, b.language, b.year, b.description].join(' '),
          ).includes(w),
        ),
    )
    if (sort === sorts[1]) found.sort((a, b) => b.downloads - a.downloads)
    else if (sort === sorts[2]) found.sort((a, b) => byName(a.title, b.title))
    else if (sort === sorts[3]) found.sort((a, b) => byName(a.author, b.author))
    else if (library) found.sort((a, b) => shelf.indexOf(a.id) - shelf.indexOf(b.id))
    return found
  }, [catalog, route, saved, recent, category, filter, sort, search, available])
  const toggleMenu = (key: string) => setMenu(menu === key ? '' : key)
  const suggest = () => {
    setMenu('')
    setRequestTitle(search.trim())
  }
  const themeButton = (
    <button
      onClick={() => setDark(!dark)}
      aria-label={'Switch to ' + (dark ? 'light' : 'dark') + ' mode'}
      className="icon theme"
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  )
  const brand = (
    <a
      href="/"
      className="brand"
      onClick={(e) => {
        e.preventDefault()
        go('/')
      }}
    >
      <img alt="" src="/book.svg" />
      BookStore
    </a>
  )
  const filtered = !!(search || category || activeFilters || available)
  return (
    <>
      <header className="top">
        <div className="wrap nav">
          {brand}
          {admin ? (
            <div className="spacer" />
          ) : (
            <>
              <nav>
                <button className={!library ? 'current' : ''} onClick={() => go('/')}>
                  Discover
                </button>
                <div className="dropdown">
                  <button
                    className="cat-nav"
                    aria-expanded={menu === 'categories'}
                    onClick={() => toggleMenu('categories')}
                  >
                    Subjects
                    <ChevronDown />
                  </button>
                  {menu === 'categories' && (
                    <div className="popup categories">
                      <button onClick={() => go('/')}>
                        <Layers />
                        All books
                      </button>
                      {categories.map((name) => {
                        const Icon = Object.hasOwn(icons, name) ? icons[name] : BookOpen
                        return (
                          <button key={name} onClick={() => go('/', name)}>
                            <Icon />
                            {name}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
                <button
                  aria-label="My Library"
                  className={library ? 'current' : ''}
                  onClick={() => go('/library')}
                >
                  <Bookmark />
                  My Library
                </button>
              </nav>
              <div className="spacer" />
              <button className="primary nav-request" aria-label="Request a book" onClick={suggest}>
                <BookPlus className="full-action" />
                <Plus className="short-action" />
                <span>
                  Request<span className="full-action"> a book</span>
                </span>
              </button>
            </>
          )}
          {themeButton}
          {admin ? (
            <button className="secondary" onClick={() => go('/')}>
              <ArrowLeft />
              Library
            </button>
          ) : (
            <div className="dropdown user">
              <button
                className="book-trigger icon"
                aria-label="Reader menu"
                aria-expanded={menu === 'user'}
                onClick={pressBook}
              >
                <BookOpen />
              </button>
              {menu === 'user' && (
                <div className="popup">
                  <button onClick={() => go('/library')}>
                    <Bookmark />
                    Saved books
                  </button>
                  <button onClick={() => go('/recent')}>
                    <History />
                    Reading history
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>
      <main className="wrap">
        {error && (
          <div className="empty" role="alert">
            {error}
            <button className="primary" onClick={refresh}>
              Retry
            </button>
          </div>
        )}
        {!catalog && !error && <div className="loading">Loading library…</div>}
        {catalog &&
          (admin ? (
            <Suspense fallback={<div className="loading">Opening admin…</div>}>
              <Admin catalog={catalog} refresh={refresh} />
            </Suspense>
          ) : (
            <>
              <section className={library ? 'shelf-search' : 'campus'}>
                {!library && (
                  <>
                    <div className="eyebrow">
                      <GraduationCap /> Students &amp; researchers
                    </div>
                    <h1>Campus Library</h1>
                    <p>For IT, computer science, engineering and PhD students.</p>
                  </>
                )}
                <label className="search">
                  <Search />
                  <input
                    ref={searchRef}
                    placeholder="Search title, author or subject"
                    value={search}
                    aria-label="Search books, authors, subjects"
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setSearch('')
                        searchRef.current?.blur()
                      }
                    }}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {search ? (
                    <button aria-label="Clear search" onClick={() => setSearch('')}>
                      <X />
                    </button>
                  ) : (
                    <kbd>/</kbd>
                  )}
                </label>
              </section>
              <section id="browse" className="browse">
                <div className="toolbar">
                  <h2>
                    {library ? 'My Library' : search ? 'Search results' : 'Browse books'}
                    <span className="result-count" aria-live="polite" aria-atomic="true">
                      {visible.length}
                      <span className="visually-hidden">
                        {visible.length === 1 ? ' book' : ' books'}
                      </span>
                    </span>
                  </h2>
                  <div className="tools">
                    <button
                      className={'secondary filters ' + (activeFilters ? 'on' : '')}
                      onClick={() => setShowFilter(true)}
                    >
                      <SlidersHorizontal />
                      Filters{activeFilters > 0 ? ' (' + activeFilters + ')' : ''}
                    </button>
                    <div className="dropdown sorting">
                      <button
                        className="secondary"
                        aria-expanded={menu === 'sort'}
                        onClick={() => toggleMenu('sort')}
                      >
                        {library && sort === sorts[0]
                          ? route === '/recent'
                            ? 'Last opened'
                            : 'Recently saved'
                          : sort}
                        <ChevronDown />
                      </button>
                      {menu === 'sort' && (
                        <div className="popup">
                          {sorts.map((s, i) => (
                            <button
                              key={s}
                              onClick={() => {
                                setSort(s)
                                setMenu('')
                              }}
                            >
                              {library && i === 0
                                ? route === '/recent'
                                  ? 'Last opened'
                                  : 'Recently saved'
                                : s}
                              {sort === s && <Check />}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="layout">
                      <button
                        aria-label="Grid view"
                        aria-pressed={layout === 'grid'}
                        onClick={() => setLayout('grid')}
                      >
                        <LayoutGrid />
                      </button>
                      <button
                        aria-label="List view"
                        aria-pressed={layout === 'list'}
                        onClick={() => setLayout('list')}
                      >
                        <List />
                      </button>
                    </div>
                  </div>
                </div>
                {library ? (
                  <div className="chips">
                    <button aria-pressed={route === '/library'} onClick={() => go('/library')}>
                      <Bookmark />
                      Saved books
                    </button>
                    <button aria-pressed={route === '/recent'} onClick={() => go('/recent')}>
                      <Clock3 />
                      Recently opened
                    </button>
                  </div>
                ) : (
                  <div
                    className={categories.length <= 3 ? 'chips compact' : 'chips'}
                    aria-label="Categories"
                  >
                    <button
                      aria-pressed={!category && !available}
                      onClick={() => {
                        select('')
                        setAvailable(false)
                      }}
                    >
                      <LayoutGrid />
                      All books
                    </button>
                    {categories.map((name) => {
                      const Icon = Object.hasOwn(icons, name) ? icons[name] : BookOpen
                      return (
                        <button
                          key={name}
                          aria-pressed={category === name}
                          onClick={() => select(name === category ? '' : name)}
                        >
                          <Icon />
                          {name}
                        </button>
                      )
                    })}
                    <button
                      className="available"
                      aria-pressed={available}
                      onClick={() => setAvailable(!available)}
                    >
                      <FileText />
                      Free PDFs
                    </button>
                  </div>
                )}
                {!!activeFilters && (
                  <div className="activeFilters">
                    {Object.entries(filter).map(
                      ([f, v]) =>
                        v && (
                          <button key={f} onClick={() => setFilter({ ...filter, [f]: '' })}>
                            {v}
                            <X />
                          </button>
                        ),
                    )}
                  </div>
                )}
                <div className={'bookset ' + layout}>
                  {visible.slice(0, limit).map((book) => (
                    <article className="book" key={book.id}>
                      <Save saved={saved.includes(book.id)} toggle={() => toggle(book.id)} />
                      <button
                        className="jacket"
                        aria-label={'Details for ' + book.title}
                        onClick={() => showDetails(book)}
                      >
                        <Cover book={book} />
                        {!book.drive && !book.catalogOnly && recent.includes(book.id) && (
                          <PageProgress book={book} />
                        )}
                      </button>
                      <div className="book-copy">
                        <div className="subject">{book.category}</div>
                        <div className="book-name">
                          <button onClick={() => showDetails(book)}>{book.title}</button>
                        </div>
                        <p>{book.author}</p>
                        <div className="book-facts">
                          <span>{book.language}</span>
                          {book.pages && <span>{book.pages} pages</span>}
                          {book.size && !book.catalogOnly && <span>{book.size} MB</span>}
                        </div>
                        {layout === 'list' && <p className="summary">{book.description}</p>}
                        <Pricing book={book} />
                        <div className="actions">
                          {book.catalogOnly ? (
                            <button className="secondary" onClick={() => showDetails(book)}>
                              View details <ArrowUpRight />
                            </button>
                          ) : (
                            <>
                              <button className="primary" onClick={() => read(book)}>
                                <BookOpen />
                                Read now
                              </button>
                              <DownloadBook compact book={book} />
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
                {limit < visible.length && (
                  <button className="secondary more" onClick={() => setLimit(limit + 24)}>
                    Show more books
                    <ChevronDown />
                  </button>
                )}
                {!visible.length && (
                  <div className="empty">
                    <LibraryBig />
                    <h3>
                      {filtered
                        ? 'No matches found'
                        : library
                          ? route === '/recent'
                            ? 'No books opened yet'
                            : 'No saved books yet'
                          : 'Your library is empty'}
                    </h3>
                    <p>
                      {filtered
                        ? 'Try another title, author or category.'
                        : library
                          ? route === '/recent'
                            ? 'Books you open will appear here.'
                            : 'Tap the bookmark on a book to save it on this device.'
                          : 'New books will appear here once published.'}
                    </p>
                    <div className="actions">
                      {(library || filtered) && (
                        <button
                          className={library ? 'primary' : 'secondary'}
                          onClick={() => (filtered ? reset() : go('/'))}
                        >
                          {filtered ? 'Clear filters' : 'Explore books'}
                        </button>
                      )}
                      {!library && (
                        <button className="primary" onClick={suggest}>
                          <BookPlus />
                          Request a book
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {library && !!visible.length && <p className="local-note">Saved on this device</p>}
              </section>
              {!library && !!visible.length && (
                <section className="suggestion">
                  <img width="138" height="94" alt="" src="/study.svg" />
                  <div>
                    <h3>Can’t find a book?</h3>
                    <p>Suggest a title for the campus library.</p>
                  </div>
                  <button className="secondary" onClick={suggest}>
                    Request a book <ArrowRight />
                  </button>
                </section>
              )}
              {showFilter && (
                <Filter
                  books={books}
                  current={filter}
                  close={() => setShowFilter(false)}
                  apply={setFilter}
                />
              )}
              {details && (
                <Modal label="Book details" kind="details" close={() => showDetails(null)}>
                  <Close close={() => showDetails(null)} />
                  <Cover book={details} />
                  <div className="description">
                    <span className="eyebrow">{details.category}</span>
                    <h2>{details.title}</h2>
                    <span className="byline">by {details.author}</span>
                    <div className="meta">
                      <Globe2 />
                      {details.language}
                      {details.year && <> · {details.year}</>}
                      {details.pages && <> · {details.pages} pages</>}
                      {!details.catalogOnly && ' · PDF'}
                      {details.size ? ' · ' + details.size + ' MB' : ''}
                    </div>
                    <p>{details.description}</p>
                    <Pricing book={details} />
                    {!!details.catalogOnly && (
                      <p className="only">Bibliographic entry. No PDF is available for this title.</p>
                    )}
                    <div className="actions">
                      {!details.catalogOnly && (
                        <>
                          <button className="primary" onClick={() => read(details)}>
                            <BookOpen />
                            Read now
                          </button>
                          <DownloadBook book={details} />
                        </>
                      )}
                      <Save saved={saved.includes(details.id)} toggle={() => toggle(details.id)} />
                    </div>
                  </div>
                </Modal>
              )}
              {reading && (
                <Suspense
                  fallback={
                    <Modal label="Loading reader" close={() => setReading(null)}>
                      <div className="loading">Opening book…</div>
                    </Modal>
                  }
                >
                  <Reader
                    book={reading}
                    saved={saved.includes(reading.id)}
                    toggle={() => toggle(reading.id)}
                    close={() => setReading(null)}
                  />
                </Suspense>
              )}
            </>
          ))}
      </main>
      <footer className="wrap">
        {brand}
        <span>Student library</span>
      </footer>
      {requestTitle !== null && !admin && (
        <BookRequest initialTitle={requestTitle} close={() => setRequestTitle(null)} />
      )}
      {toast && (
        <div className="toast" role="status">
          <BookOpenCheck />
          {toast}
        </div>
      )}
    </>
  )
}

function PageProgress({ book }: { book: Book }) {
  let page = 0
  try {
    page = Number(localStorage.getItem('bookstore:page:' + book.id))
  } catch {
    return null
  }
  if (!book.pages || !Number.isInteger(page) || page < 2 || page > book.pages) return null
  return (
    <span className="reading-progress">
      <span>
        Page {page} of {book.pages}
      </span>
      <progress value={page} max={book.pages} />
    </span>
  )
}

function Pricing({ book }: { book: Book }) {
  return (
    <div className="pricing">
      {book.catalogOnly ? (
        <span className="catalog-label">Catalog only</span>
      ) : (
        <span className="free">Free PDF</span>
      )}
      {book.price && book.priceSource && (
        <a href={book.priceSource} target="_blank" rel="noreferrer" title="View print listing">
          {book.priceLabel} {book.price}
          <ExternalLink />
        </a>
      )}
    </div>
  )
}

type Filters = { author: string; language: string }
function Filter({
  books,
  current,
  close,
  apply,
}: {
  books: Book[]
  current: Filters
  close: () => void
  apply: (value: Filters) => void
}) {
  const [draft, set] = useState(current)
  return (
    <Modal label="Filter books" close={close} kind="filter-modal">
      <Close close={close} />
      <h2>Filter books</h2>
      {(['author', 'language'] as const).map((k) => (
        <label className="field" key={k}>
          {k === 'author' ? 'Author' : 'Language'}
          <select
            aria-label={k === 'author' ? 'Author' : 'Language'}
            value={draft[k]}
            onChange={(e) => set({ ...draft, [k]: e.target.value })}
          >
            <option value="">All {k}s</option>
            {distinct(books.map((b) => b[k])).map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      ))}
      <div className="actions">
        <button
          className="secondary"
          onClick={() => {
            apply({ author: '', language: '' })
            close()
          }}
        >
          Reset
        </button>
        <button
          className="primary"
          onClick={() => {
            apply(draft)
            close()
          }}
        >
          Apply filters
        </button>
      </div>
    </Modal>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
