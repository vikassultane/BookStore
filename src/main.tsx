import { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  Moon,
  Sun,
  LayoutGrid,
  List,
  SlidersHorizontal,
  Sparkles,
  Mountain,
  Heart,
  ScanSearch,
  Telescope,
  Feather,
  Ghost,
  WandSparkles,
  LibraryBig,
  UserRound,
  LockKeyhole,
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

const Reader = lazy(() => import('./Reader'))
const Admin = lazy(() => import('./Admin'))
const byName = (a: string, b: string) => a.localeCompare(b)
const icons: Record<string, LucideIcon> = {
  Fiction: BookOpen,
  Adventure: Mountain,
  Romance: Heart,
  Mystery: ScanSearch,
  Fantasy: WandSparkles,
  Philosophy: Feather,
  Horror: Ghost,
  'Science Fiction': Telescope,
}
const sorts = ['Recently added', 'Most popular', 'Title A–Z', 'Author A–Z']
const getRoute = () => location.pathname.replace(/\/$/, '') || '/'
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
  const [details, showDetails] = useState<Book | null>(null)
  const [reading, setReading] = useState<Book | null>(null)
  const [menu, setMenu] = useState('')
  const [limit, setLimit] = useState(24)
  const [toast, setToast] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const library = route === '/library' || route === '/recent',
    admin = route === '/admin'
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
    const outside = (e: Event) => {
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
  useEffect(() => setLimit(24), [category, sort, search, filter, route])
  const reset = () => {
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
    showDetails(null)
    setReading(book)
    setRecent([book.id, ...recent.filter((id) => id !== book.id)].slice(0, 100))
  }
  const books = catalog?.books ?? []
  const categories = useMemo(() => sortCategories(catalog?.categories ?? []), [catalog])
  const featured = useMemo(() => {
    const picks = books.filter((b) => b.featured).sort((a, b) => a.featured - b.featured)
    return picks.length ? picks : books.slice(0, 3)
  }, [catalog])
  const visible = useMemo(() => {
    const shelf = route === '/recent' ? recent : saved
    const words = normalize(search).trim().split(/\s+/)
    const found = books.filter(
      (b) =>
        (!library || shelf.includes(b.id)) &&
        (!category || category === b.category) &&
        (!filter.author || b.author === filter.author) &&
        (!filter.language || b.language === filter.language) &&
        words.every((w) =>
          normalize([b.title, b.author, b.category, b.language, b.year].join(' ')).includes(w),
        ),
    )
    if (sort === sorts[1]) found.sort((a, b) => b.downloads - a.downloads)
    else if (sort === sorts[2]) found.sort((a, b) => byName(a.title, b.title))
    else if (sort === sorts[3]) found.sort((a, b) => byName(a.author, b.author))
    else if (library) found.sort((a, b) => shelf.indexOf(a.id) - shelf.indexOf(b.id))
    return found
  }, [catalog, route, saved, recent, category, filter, sort, search])
  const toggleMenu = (key: string) => setMenu(menu === key ? '' : key)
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
  const filtered = !!(search || category || activeFilters)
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
                    Categories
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
              <label className="search">
                <Search />
                <input
                  ref={searchRef}
                  placeholder="Search books, authors..."
                  value={search}
                  aria-label="Search books, authors"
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
                className="avatar icon"
                aria-label="Reader menu"
                aria-expanded={menu === 'user'}
                onClick={() => toggleMenu('user')}
              >
                <UserRound />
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
                  <hr />
                  <button onClick={() => go('/admin')}>
                    <LockKeyhole />
                    Admin panel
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
              {!library && !search && !!featured.length && (
                <Hero books={featured} read={read} details={showDetails} saved={saved} toggle={toggle} />
              )}
              <section id="browse" className={'browse ' + (library || search ? 'standalone' : '')}>
                <div className="toolbar">
                  <h2>{library ? 'My Library' : search ? 'Search results' : 'Explore Books'}</h2>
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
                  <div className="chips" aria-label="Categories">
                    <button aria-pressed={!category} onClick={() => select('')}>
                      <LayoutGrid />
                      All Books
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
                      <button
                        className="jacket"
                        aria-label={'Details for ' + book.title}
                        onClick={() => showDetails(book)}
                      >
                        <Cover book={book} />
                      </button>
                      <div className="book-copy">
                        <div className="book-name">
                          <button onClick={() => showDetails(book)}>{book.title}</button>
                          <Save saved={saved.includes(book.id)} toggle={() => toggle(book.id)} />
                        </div>
                        <p>{book.author}</p>
                        {layout === 'list' && (
                          <>
                            <p className="summary">{book.description}</p>
                            <div className="actions">
                              <button className="primary" onClick={() => read(book)}>
                                <BookOpen />
                                Read now
                              </button>
                              <DownloadBook compact book={book} />
                            </div>
                          </>
                        )}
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
                    {(library || filtered) && (
                      <button className="primary" onClick={() => (filtered ? reset() : go('/'))}>
                        {filtered ? 'Clear filters' : 'Explore books'}
                      </button>
                    )}
                  </div>
                )}
                {library && !!visible.length && <p className="local-note">Saved on this device</p>}
              </section>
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
                      {details.year && <> · {details.year}</>} · PDF
                      {details.size ? ' · ' + details.size + ' MB' : ''}
                    </div>
                    <p>{details.description}</p>
                    <div className="actions">
                      <button className="primary" onClick={() => read(details)}>
                        <BookOpen />
                        Read now
                      </button>
                      <DownloadBook book={details} />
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
        <button onClick={() => go(admin ? '/' : '/admin')}>
          {admin ? 'Discover books' : 'Admin panel'}
        </button>
      </footer>
      {toast && (
        <div className="toast" role="status">
          <BookOpenCheck />
          {toast}
        </div>
      )}
    </>
  )
}

function Hero({
  books,
  read,
  details,
  saved,
  toggle,
}: {
  books: Book[]
  read: (b: Book) => void
  details: (b: Book) => void
  saved: string[]
  toggle: (id: string) => void
}) {
  const [index, at] = useState(0)
  const i = index % books.length,
    book = books[i]
  const touch = useRef<number | null>(null)
  const step = (d: number) => at((i + d + books.length) % books.length)
  return (
    <section
      className={'hero slide-' + (i % 3)}
      aria-label="Featured books"
      aria-roledescription="carousel"
      onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        const dx = (touch.current ?? 0) - e.changedTouches[0].clientX
        if (touch.current !== null && Math.abs(dx) > 55) step(Math.sign(dx))
        touch.current = null
      }}
    >
      <div className="scenery" />
      <div className="hero-text" key={book.id} aria-live="polite">
        <span className="eyebrow">
          <Sparkles fill="currentColor" />
          Featured book
        </span>
        <h1 className={book.title.length > 22 ? 'long' : ''}>
          <button onClick={() => details(book)}>{book.title}</button>
        </h1>
        <div className="byline">
          by <strong>{book.author}</strong>
        </div>
        <p>{book.description}</p>
        <div className="actions">
          <button className="primary" onClick={() => read(book)}>
            <BookOpen />
            Read now
          </button>
          <Save saved={saved.includes(book.id)} toggle={() => toggle(book.id)} />
        </div>
      </div>
      <button className="display-book" aria-label={'View ' + book.title} onClick={() => details(book)}>
        <span className="hardback" key={book.id}>
          <Cover book={book} />
        </span>
      </button>
      {books.length > 1 && (
        <>
          <div className="indicators">
            {books.map((b, j) => (
              <button
                key={b.id}
                aria-label={'Featured book ' + (j + 1)}
                aria-pressed={i === j}
                onClick={() => at(j)}
              />
            ))}
          </div>
          <div className="arrows">
            <button aria-label="Previous book" className="icon" onClick={() => step(-1)}>
              <ChevronLeft />
            </button>
            <button aria-label="Next book" className="icon" onClick={() => step(1)}>
              <ChevronRight />
            </button>
          </div>
        </>
      )}
    </section>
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
