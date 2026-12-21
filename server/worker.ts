import type { D1Database } from '@cloudflare/workers-types'
import { driveLink, type Book } from '../src/model.ts'

export interface FileStore {
  put(key: string, data: ArrayBuffer): Promise<unknown>
  get(key: string, type: 'arrayBuffer'): Promise<ArrayBuffer | null>
  delete(key: string): Promise<unknown>
}
interface Env {
  FILES: FileStore
  DB: D1Database
  ASSETS: { fetch: (req: Request) => Promise<Response> }
}
class BadRequest extends Error {
  status: number
  constructor(reason: string, status = 400) {
    super(reason)
    this.status = status
  }
}
function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      ...headers,
    },
  })
}
async function digest(input: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return [...new Uint8Array(hash)].map((x) => x.toString(16).padStart(2, '0')).join('')
}
function field(v: unknown, label: string, max: number, required = true) {
  const s = typeof v === 'string' ? v.trim() : ''
  if ((required && !s) || s.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s))
    throw new BadRequest('Check ' + label + ' (up to ' + max + ' characters).')
  return s
}
function validCover(input: unknown) {
  if (typeof input !== 'string' || !input.startsWith('data:image/webp;base64,') || input.length > 190000)
    throw new BadRequest('Choose a smaller cover image.')
  const data = input.split(',')[1]
  let buf
  try {
    buf = atob(data)
  } catch {
    throw new BadRequest('Invalid cover.')
  }
  if (buf.slice(0, 4) !== 'RIFF' || buf.slice(8, 15) !== 'WEBPVP8')
    throw new BadRequest('Invalid cover.')
  return data
}
async function readBody(req: Request) {
  if (!/^application\/json(?:;|$)/i.test(req.headers.get('Content-Type') || ''))
    throw new BadRequest('JSON required.', 415)
  const reader = req.body?.getReader()
  if (!reader) throw new BadRequest('Missing data.')
  let raw = '',
    bytes = 0
  const decode = new TextDecoder()
  while (true) {
    const chunk = await reader.read()
    if (chunk.done) break
    bytes += chunk.value.byteLength
    if (bytes > 210000) {
      await reader.cancel()
      throw new BadRequest('Request is too large.', 413)
    }
    raw += decode.decode(chunk.value, { stream: true })
  }
  try {
    const obj = JSON.parse(raw + decode.decode())
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj as Record<string, unknown>
  } catch {
    /* invalid JSON */
  }
  throw new BadRequest('Invalid request.')
}

const MAX_FILE = 20 * 1024 * 1024
async function uploadBody(req: Request) {
  const length = Number(req.headers.get('content-length'))
  if (!length || length > MAX_FILE + 220000) throw new BadRequest('Upload a PDF up to 20 MiB.', 413)
  const form = await req.formData()
  const file = form.get('pdf'),
    raw = form.get('details')
  if (
    !file ||
    typeof file === 'string' ||
    file.type !== 'application/pdf' ||
    file.size > MAX_FILE ||
    file.size < 16
  )
    throw new BadRequest('Choose a PDF up to 20 MiB.')
  if (typeof raw !== 'string' || raw.length > 210000) throw new BadRequest('Invalid details.')
  let details: Record<string, unknown>
  try {
    details = JSON.parse(raw)
  } catch {
    throw new BadRequest('Invalid details.')
  }
  if (
    !details ||
    typeof details !== 'object' ||
    Array.isArray(details) ||
    details.books ||
    details.id ||
    details.link ||
    details.catalogOnly ||
    details.confirmed !== true
  )
    throw new BadRequest('Confirm publishing rights and provide one new book.')
  const data = await file.arrayBuffer(),
    decode = new TextDecoder()
  if (
    !decode.decode(data.slice(0, 8)).startsWith('%PDF-') ||
    !decode.decode(data.slice(-2048)).includes('%%EOF')
  )
    throw new BadRequest('The file does not appear to be a complete PDF.')
  return { data, details }
}

function priceInfo(item: Record<string, unknown>) {
  const price = field(item.price, 'price', 22, false)
  if (!price) return [null, null, null] as const
  const source = field(item.priceSource, 'price source', 1000)
  const label = field(item.priceLabel, 'edition type', 30, false) || 'Print price'
  if (
    !/^(₹|\$|€|£|INR |USD |EUR |GBP )\s*[0-9]{1,8}(?:\.[0-9]{1,2})?$/.test(price) ||
    !['Print price', 'Paperback', 'Hardcover', 'Original price', 'Print MRP'].includes(label)
  )
    throw new BadRequest('Include currency in the price, for example ₹250 or $23.99.')
  let parsed
  try {
    parsed = new URL(source)
  } catch {
    throw new BadRequest('Enter the price source URL.')
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password)
    throw new BadRequest('Use an HTTPS listing URL.')
  return [price, parsed.href, label] as const
}

export async function api(req: Request, db: D1Database, files?: FileStore) {
  try {
    const url = new URL(req.url),
      path = url.pathname.slice(4)
    const now = Date.now()
    if (!db) throw new BadRequest('The catalog database is unavailable.', 503)
    const query = (sql: string, ...args: (string | number | null)[]) => {
      const stmt = db.prepare(sql)
      return args.length ? stmt.bind(...args) : stmt
    }
    const audit = (entry: string) => query('INSERT INTO activity(time,entry) VALUES(?,?)', now, entry)
    if (req.method === 'GET' && path === '/catalog') {
      const [books, categories] = await db.batch([
        query(
          'SELECT id,title,author,category,description,language,year,drive,resource,size,featured,added,downloads,coverVersion,catalogOnly,pages,price,priceSource,priceLabel FROM books WHERE archived=0 ORDER BY added DESC',
        ),
        query(`SELECT c.name FROM categories c WHERE NOT EXISTS
          (SELECT 1 FROM books b WHERE b.category=c.name AND b.archived=1)
          OR EXISTS(SELECT 1 FROM books b WHERE b.category=c.name AND b.archived=0)
          ORDER BY name`),
      ])
      return json({
        books: books.results,
        categories: categories.results.map((c) => (c as { name: string }).name),
      })
    }
    if (req.method === 'GET' && /^\/cover\/[\w-]+$/.test(path)) {
      const img = await query('SELECT image FROM covers WHERE id=?', path.slice(7)).first<string>(
        'image',
      )
      if (!img) return json({ error: 'No cover.' }, 404)
      return new Response(
        Uint8Array.from(atob(img), (c) => c.charCodeAt(0)),
        {
          headers: {
            'Content-Type': 'image/webp',
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'public, max-age=3600',
          },
        },
      )
    }
    if ((req.method === 'GET' || req.method === 'HEAD') && /^\/pdf\/[\w-]+$/.test(path)) {
      const book = await query(
        'SELECT objectKey,title FROM books WHERE id=? AND archived=0 AND catalogOnly=0',
        path.slice(5),
      ).first<{ title: string; objectKey: string | null }>()
      const key = book?.objectKey
      if (!key) return json({ error: 'PDF not found.' }, 404)
      const data = await files?.get(key, 'arrayBuffer')
      if (!data)
        return json({ error: 'This PDF is still becoming available. Retry shortly.' }, 503, {
          'Retry-After': '30',
        })
      const filename = encodeURIComponent(book.title.replace(/[\\/]/g, '-') + '.pdf').replace(
        /['()*]/g,
        (c) => '%' + c.charCodeAt(0).toString(16),
      )
      const headers = {
        'Content-Type': 'application/pdf',
        'Content-Length': String(data.byteLength),
        'Content-Disposition': 'inline; filename="book.pdf"; filename*=UTF-8\'\'' + filename,
        'Cache-Control': 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'none'",
      }
      return new Response(req.method === 'HEAD' ? null : data, { headers })
    }
    const write = req.method === 'POST'
    if (write && req.headers.get('origin') !== url.origin)
      throw new BadRequest('Invalid request origin.', 403)
    const multipart =
      write && path === '/save' && req.headers.get('content-type')?.startsWith('multipart/form-data;')
    let body = write && !multipart ? await readBody(req) : {}
    if (write && path === '/download') {
      const id = field(body.id, 'book', 50)
      // Count link clicks, with a per-title cooldown to coalesce immediate retries.
      await query(
        'UPDATE books SET downloads=downloads+1, counted=? WHERE id=? AND counted<? AND archived=0 AND catalogOnly=0',
        now,
        id,
        now - 5000,
      ).run()
      return json({ ok: true })
    }
    const secure = url.protocol === 'https:' ? '; Secure' : ''
    const cookie = (v: string, age: number) => ({
      'Set-Cookie':
        'library_session=' + v + '; Path=/api; SameSite=Strict; HttpOnly; Max-Age=' + age + secure,
    })
    if (write && path === '/login') {
      const ip = await digest(
        (req.headers.get('CF-Connecting-IP') || 'local') + '|' + Math.floor(now / 600000),
      )
      const row = await query(
        'INSERT INTO attempts(ip,count,until) VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET count=count+1 RETURNING count',
        ip,
        now + 600000,
      ).first<{ count: number }>()
      if (!row || row.count > 8) throw new BadRequest('Too many attempts. Try again in 10 minutes.', 429)
      const key = await digest(field(body.key, 'admin key', 180))
      if (!(await query("SELECT 1 FROM settings WHERE name='adminHash' AND value=?", key).first())) {
        throw new BadRequest('That admin key is incorrect.', 401)
      }
      const token = crypto.randomUUID() + crypto.randomUUID()
      await db.batch([
        query('DELETE FROM attempts WHERE until<? OR ip=?', now, ip),
        query('DELETE FROM sessions WHERE expires<?', now),
        query('INSERT INTO sessions(hash,expires) VALUES(?,?)', await digest(token), now + 28800000),
        audit('Signed in'),
      ])
      return json({ ok: true }, 200, cookie(token, 28800))
    }
    const session = req.headers.get('Cookie')?.match(/(?:^|;\s*)library_session=([\w-]+)/)?.[1]
    const hash = session ? await digest(session) : ''
    if (
      !session ||
      !(await query('SELECT 1 FROM sessions WHERE hash=? AND expires>?', hash, now).first())
    )
      throw new BadRequest('Sign in to manage the library.', 401)
    if (req.method === 'GET' && path === '/admin') {
      const activity = await query('SELECT time,entry FROM activity ORDER BY time DESC LIMIT 20').all()
      const folder = await query("SELECT value FROM settings WHERE name='driveFolder'").first('value')
      return json({ activity: activity.results, folder })
    }
    if (write && path === '/logout') {
      await db.batch([query('DELETE FROM sessions WHERE hash=?', hash), audit('Signed out')])
      return json({ ok: true }, 200, cookie('', 0))
    }
    if (write && path === '/category') {
      const name = field(body.name, 'category', 45)
      const next = field(body.next, 'category', 45, false)
      if (
        body.remove &&
        (await query('SELECT 1 FROM books WHERE category=? COLLATE NOCASE', name).first())
      )
        throw new BadRequest('Reassign books in this category before removing it.')
      const change = body.remove
        ? query('DELETE FROM categories WHERE name=?', name)
        : next
          ? query('UPDATE categories SET name=? WHERE name=?', next, name)
          : query('INSERT INTO categories(name) VALUES(?)', name)
      await db.batch([
        change,
        audit(
          body.remove
            ? 'Removed ' + name
            : next
              ? 'Renamed ' + name + ' to ' + next
              : 'Added category ' + name,
        ),
      ])
      return json({ ok: true })
    }
    if (write && path === '/remove') {
      const id = field(body.id, 'book ID', 50)
      const book = await query('SELECT title,objectKey FROM books WHERE id=? AND archived=0', id).first<{
        title: string
        objectKey: string | null
      }>()
      if (!book) throw new BadRequest('Book not found.', 404)
      await db.batch([
        query('DELETE FROM books WHERE id=? AND archived=0', id),
        audit('Removed ' + book.title),
      ])
      if (book.objectKey) await files?.delete(book.objectKey)
      return json({ ok: true })
    }
    if (write && path === '/save') {
      const upload = multipart ? await uploadBody(req) : null
      if (upload) body = upload.details
      let storedKey: string | null = null
      const entries = Array.isArray(body.books) ? body.books : [body]
      if (!entries.length || entries.length > 20) throw new BadRequest('Select between 1 and 20 books.')
      const batch = []
      for (const [index, item] of entries.entries()) {
        if (!item || typeof item !== 'object') throw new BadRequest('Invalid book.')
        const data = item as Record<string, unknown>
        const id = data.id ? field(data.id, 'ID', 50) : crypto.randomUUID()
        const old = data.id
          ? await query('SELECT * FROM books WHERE id=? AND archived=0', id).first<
              Book & { objectKey: string | null }
            >()
          : null
        if (data.id && !old) throw new BadRequest('Book not found.', 404)
        const title = field(data.title, 'title', 180),
          author = field(data.author, 'author', 110)
        const category = field(data.category, 'category', 45),
          description = field(data.description, 'description', 1400, false)
        const language = field(data.language, 'language', 40, false) || 'English'
        const year = data.year ? Number(data.year) : null
        if (year !== null && (!Number.isInteger(year) || year < 1 || year > 9999))
          throw new BadRequest('Check the publication year.')
        const size = upload
          ? Math.max(0.01, Number((upload.data.byteLength / 1000000).toFixed(2)))
          : old?.objectKey
            ? old.size
            : data.size
              ? Number(data.size)
              : null
        const catalogOnly = old ? old.catalogOnly : data.catalogOnly === true ? 1 : 0
        const pages = data.pages ? Number(data.pages) : null
        if (pages !== null && (!Number.isInteger(pages) || pages < 1 || pages > 99999))
          throw new BadRequest('Check the number of pages.')
        const [price, priceSource, priceLabel] = priceInfo(data)
        if (size !== null && (!Number.isFinite(size) || size <= 0 || size > 5000000))
          throw new BadRequest('Enter the PDF size in MB.')
        const link = data.link ? driveLink(field(data.link, 'public PDF link', 1024)) : null
        if (link && (old?.objectKey || catalogOnly))
          throw new BadRequest('Cannot mix different sources.')
        if (!catalogOnly && !upload && !old?.objectKey && !link)
          throw new BadRequest('Use a Google Drive file link for “' + title + '”.')
        if (
          link &&
          (!old || old.drive !== link.drive || old.resource !== link.resource) &&
          body.confirmed !== true
        )
          throw new BadRequest('Confirm sharing and distribution rights first.')
        const cover = data.cover ? validCover(data.cover) : null
        const version = cover ? crypto.randomUUID() : (old?.coverVersion ?? null)
        const featured = data.featured ? old?.featured || 1 : 0
        const objectKey = upload ? 'pdf/' + crypto.randomUUID() : (old?.objectKey ?? null)
        if (upload) storedKey = objectKey
        batch.push(
          query('INSERT OR IGNORE INTO categories(name) VALUES(?)', category),
          query(
            `INSERT INTO books(id,title,author,category,description,language,year,drive,resource,size,featured,added,coverVersion,objectKey,catalogOnly,pages,price,priceSource,priceLabel)
            VALUES(?,?,?,(SELECT name FROM categories WHERE name=?),?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET title=excluded.title,author=excluded.author,category=excluded.category,
            description=excluded.description,language=excluded.language,year=excluded.year,drive=excluded.drive,
            resource=excluded.resource,size=excluded.size,featured=excluded.featured,coverVersion=excluded.coverVersion,
            pages=excluded.pages,price=excluded.price,priceSource=excluded.priceSource,priceLabel=excluded.priceLabel`,
            id,
            title,
            author,
            category,
            description,
            language,
            year,
            link?.drive ?? null,
            link?.resource ?? null,
            size,
            featured,
            old?.added ?? now - index,
            version,
            objectKey,
            catalogOnly,
            pages,
            price,
            priceSource,
            priceLabel,
          ),
          audit((old ? 'Edited ' : 'Published ') + title),
        )
        if (cover) batch.push(query('INSERT OR REPLACE INTO covers(id,image) VALUES(?,?)', id, cover))
      }
      if (upload && storedKey) {
        if (!files) throw new BadRequest('File storage is unavailable.', 503)
        await files.put(storedKey, upload.data)
      }
      try {
        await db.batch(batch)
      } catch (err) {
        if (storedKey) await files?.delete(storedKey)
        throw err
      }
      return json({ ok: true })
    }
    return json({ error: 'Not found.' }, 404)
  } catch (e) {
    if (e instanceof BadRequest) return json({ error: e.message }, e.status)
    if (e instanceof Error && e.message.includes('UNIQUE constraint'))
      return json({ error: 'That PDF or category already exists.' }, 409)
    console.error('Library request failed', e instanceof Error ? e.name : 'error')
    return json({ error: 'The library is unavailable. Please try again.' }, 503)
  }
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url)
    if (
      url.hostname === 'bookstore-vikas.pages.dev' ||
      url.hostname.endsWith('.bookstore-vikas.pages.dev')
    ) {
      const next = ['/library', '/recent'].includes(url.pathname) ? url.pathname : '/'
      return Response.redirect('https://studybookstore.pages.dev' + next, 302)
    }
    if (/^\/admin\/?$/.test(url.pathname)) return Response.redirect(url.origin + '/', 302)
    return url.pathname.startsWith('/api/') ? api(request, env.DB, env.FILES) : env.ASSETS.fetch(request)
  },
}
