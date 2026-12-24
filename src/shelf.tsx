import { ArrowRight, BookMarked } from 'lucide-react'
import { pageTotal, readingKey, type Book } from './model'
import { Cover } from './common'

export function currentPage(book: Book) {
  try {
    const page = Number(localStorage.getItem('bookstore:page:' + readingKey(book)))
    return Number.isInteger(page) && page > 0 ? page : 0
  } catch {
    return 0
  }
}

export function savedPages(book: Book): number[] {
  if (book.catalogOnly) return []
  try {
    const data: unknown = JSON.parse(localStorage.getItem('bookstore:marks:' + readingKey(book)) || '[]')
    return Array.isArray(data)
      ? data.filter((n) => Number.isInteger(n) && n > 0 && n <= (pageTotal(book) ?? Infinity))
      : []
  } catch {
    return []
  }
}

export function ReadingShelf({
  recent,
  books,
  read,
}: {
  recent: string[]
  books: Book[]
  read: (b: Book) => void
}) {
  const active = recent
    .map((id) => books.find((b) => b.id === id))
    .find((b) => b && !b.catalogOnly && currentPage(b) > 0 && currentPage(b) < (pageTotal(b) ?? 0))
  if (!active) return null
  const page = currentPage(active)
  const total = pageTotal(active)!
  return (
    <section className="resume" aria-label="Continue reading">
      <Cover book={active} />
      <div className="resume-copy">
        <div className="eyebrow">
          <BookMarked />
          Continue reading
        </div>
        <h3>{active.title}</h3>
        <p>{active.author}</p>
        <div className="resume-track">
          <progress value={page} max={total} />
          <span>
            {Math.floor((page / total) * 100)}% · Page {page} of {total}
          </span>
        </div>
      </div>
      <button className="primary" onClick={() => read(active)}>
        Resume <ArrowRight />
      </button>
    </section>
  )
}

export function MarkLinks({ book, read }: { book: Book; read: (b: Book, page: number) => void }) {
  return (
    <div className="mark-links">
      {savedPages(book).map((page) => (
        <button key={page} onClick={() => read(book, page)}>
          Page {page}
        </button>
      ))}
    </div>
  )
}
