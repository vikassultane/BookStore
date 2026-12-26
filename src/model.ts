export interface Book {
  id: string
  title: string
  author: string
  category: string
  description: string
  language: string
  year: number | null
  drive: string | null
  resource: string | null
  size: number | null
  featured: number
  added: number
  downloads: number
  coverVersion: string | null
  catalogOnly: number
  pages: number | null
  price: string | null
  priceLabel: string | null
  priceSource: string | null
}
export interface Catalog {
  books: Book[]
  categories: string[]
}
export interface Dashboard {
  folder: string
  newCount: number
  activity: { time: number; entry: string }[]
}

export function driveLink(input: string) {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return null
  }
  if (url.origin !== 'https://drive.google.com') return null
  const id =
    url.pathname.match(/^\/file\/(?:u\/\d+\/)?d\/([\w-]+)(?:\/|$)/)?.[1] ??
    (['/open', '/uc'].includes(url.pathname) ? url.searchParams.get('id') : null)
  const resource = url.searchParams.get('resourcekey')
  if (!id || !/^[\w-]{10,150}$/.test(id) || (resource && !/^[\w-]{1,150}$/.test(resource))) return null
  return { drive: id, resource: resource || null }
}

export function driveUrl(
  b: { drive: string | null; resource: string | null },
  mode: 'view' | 'preview' | 'download',
) {
  const url = new URL(
    mode === 'download'
      ? 'https://drive.google.com/uc'
      : 'https://drive.google.com/file/d/' + b.drive + '/' + mode,
  )
  if (mode === 'download') {
    url.searchParams.set('export', 'download')
    url.searchParams.set('id', b.drive!)
  }
  if (b.resource) url.searchParams.set('resourcekey', b.resource)
  return url.href
}
export const pdfUrl = (b: Book) => (b.drive ? driveUrl(b, 'download') : '/api/pdf/' + b.id)
export function coverUrl(b: Book) {
  if (b.coverVersion) return '/api/cover/' + b.id + '?v=' + b.coverVersion
  if (!b.drive || b.catalogOnly || !/^[\w-]{10,150}$/.test(b.drive)) return null
  // Drive generates the first-page preview. No separate cover upload is needed.
  const preview = new URL('https://lh3.googleusercontent.com/d/' + b.drive + '=w480')
  if (b.resource) preview.searchParams.set('resourcekey', b.resource)
  return preview.href
}

// A replaced Drive link may point to a different edition with different pagination.
export const readingKey = (book: Book) => (book.drive ? book.id + '@' + book.drive : book.id)
// Carry local progress over once if a hosted PDF moves to Drive under the same ID.
// Never transfer progress between two different Drive editions.
export function migrateHostedProgress(books: Book[], storage: Storage) {
  for (const book of books) {
    if (!book.drive || book.catalogOnly) continue
    for (const field of ['page', 'marks']) {
      const prefix = 'bookstore:' + field + ':'
      const old = prefix + book.id
      const value = storage.getItem(old)
      if (value === null) continue
      const next = prefix + readingKey(book)
      if (storage.getItem(next) === null) storage.setItem(next, value)
      storage.removeItem(old)
    }
  }
}
export function pageTotal(book: Book) {
  if (book.drive) {
    try {
      const total = Number(localStorage.getItem('bookstore:length:' + readingKey(book)))
      if (Number.isSafeInteger(total) && total > 0) return total
    } catch {
      /* browser storage unavailable */
    }
  }
  return book.pages
}
