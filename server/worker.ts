import type { D1Database } from '@cloudflare/workers-types'
import { driveLink, type Book } from '../src/model.ts'

interface Env {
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

export async function api(req: Request, db: D1Database) {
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
          'SELECT id,title,author,category,description,language,year,drive,resource,size,featured,added,downloads,coverVersion FROM books ORDER BY added DESC',
        ),
        query('SELECT name FROM categories ORDER BY name'),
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
    const write = req.method === 'POST'
    if (write && req.headers.get('origin') !== url.origin)
      throw new BadRequest('Invalid request origin.', 403)
    const body = write ? await readBody(req) : {}
    if (write && path === '/download') {
      const id = field(body.id, 'book', 50)
      // Count link clicks, with a per-title cooldown to coalesce immediate retries.
      await query(
        'UPDATE books SET downloads=downloads+1, counted=? WHERE id=? AND counted<?',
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
      const book = await query('SELECT title FROM books WHERE id=?', id).first<Book>()
      if (!book) throw new BadRequest('Book not found.', 404)
      await db.batch([query('DELETE FROM books WHERE id=?', id), audit('Removed ' + book.title)])
      return json({ ok: true })
    }
    if (write && path === '/save') {
      const entries = Array.isArray(body.books) ? body.books : [body]
      if (!entries.length || entries.length > 20) throw new BadRequest('Select between 1 and 20 books.')
      const batch = []
      for (const [index, item] of entries.entries()) {
        if (!item || typeof item !== 'object') throw new BadRequest('Invalid book.')
        const data = item as Record<string, unknown>
        const id = data.id ? field(data.id, 'ID', 50) : crypto.randomUUID()
        const old = data.id ? await query('SELECT * FROM books WHERE id=?', id).first<Book>() : null
        if (data.id && !old) throw new BadRequest('Book not found.', 404)
        const title = field(data.title, 'title', 180),
          author = field(data.author, 'author', 110)
        const category = field(data.category, 'category', 45),
          description = field(data.description, 'description', 1400, false)
        const language = field(data.language, 'language', 40, false) || 'English'
        const year = data.year ? Number(data.year) : null
        if (year !== null && (!Number.isInteger(year) || year < 1 || year > 9999))
          throw new BadRequest('Check the publication year.')
        const size = data.size ? Number(data.size) : null
        if (size !== null && (!Number.isFinite(size) || size <= 0 || size > 5000000))
          throw new BadRequest('Enter the PDF size in MB.')
        const link = data.link ? driveLink(field(data.link, 'public PDF link', 1024)) : null
        if ((!old || old.drive || data.link) && !link)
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
        batch.push(
          query('INSERT OR IGNORE INTO categories(name) VALUES(?)', category),
          query(
            `INSERT INTO books(id,title,author,category,description,language,year,drive,resource,size,featured,added,coverVersion)
            VALUES(?,?,?,(SELECT name FROM categories WHERE name=?),?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET title=excluded.title,author=excluded.author,category=excluded.category,
            description=excluded.description,language=excluded.language,year=excluded.year,drive=excluded.drive,
            resource=excluded.resource,size=excluded.size,featured=excluded.featured,coverVersion=excluded.coverVersion`,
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
          ),
          audit((old ? 'Edited ' : 'Published ') + title),
        )
        if (cover) batch.push(query('INSERT OR REPLACE INTO covers(id,image) VALUES(?,?)', id, cover))
      }
      await db.batch(batch)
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
    return new URL(request.url).pathname.startsWith('/api/')
      ? api(request, env.DB)
      : env.ASSETS.fetch(request)
  },
}
