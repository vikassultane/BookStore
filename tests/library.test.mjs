import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import worker, { api } from '../server/worker.ts'
import { localDB } from '../scripts/local-db.mjs'
import { driveLink, driveUrl, coverUrl, migrateHostedProgress } from '../src/model.ts'
const drive = '1demo_7890123456789012345678'
const link = 'https://drive.google.com/file/d/' + drive + '/view?usp=sharing&resourcekey=0-key'
const sampleCover =
  'data:image/webp;base64,UklGRjgAAABXRUJQVlA4ICwAAACQAQCdASoEAAUAAgA0JaACdLoAA5gA/vmTb/+QH/+QH/+QH/8gP+IXeyAwAA=='
const entry = {
  title: 'Author’s notes',
  author: 'A reader',
  category: 'New shelf',
  link,
  confirmed: true,
}
function library(t) {
  const key = randomUUID(),
    db = localDB(':memory:', key)
  t.after(() => db.close())
  let cookie = ''
  const call = async (path, data, origin = 'https://test.example', ip = '192.0.2.1', range) => {
    const response = await api(
      new Request('https://test.example/api/' + path, {
        method: data ? 'POST' : 'GET',
        body: data instanceof FormData ? data : data ? JSON.stringify(data) : undefined,
        headers:
          data instanceof FormData
            ? { origin, cookie, 'content-length': '512' }
            : {
                origin,
                cookie,
                'Content-Type': 'application/json',
                'CF-Connecting-IP': ip,
                ...(range ? { Range: range } : {}),
              },
      }),
      db,
      db.files,
    )
    if (response.headers.has('set-cookie')) {
      assert.match(response.headers.get('set-cookie'), /HttpOnly.*Secure/)
      cookie = response.headers.get('set-cookie').split(';')[0]
    }
    return response
  }
  return {
    call,
    login: async () => assert.equal((await call('login', { key })).status, 200),
    catalog: async () => await (await call('catalog')).json(),
  }
}
test('Drive links preserve resource keys and exclude folders and non-Drive URLs', () => {
  assert.equal(driveLink('https://drive.google.com/drive/folders/' + drive), null)
  assert.equal(driveLink('https://example.org/file/d/' + drive), null)
  assert.deepEqual(driveLink(link), { drive, resource: '0-key' })
  assert.equal(driveLink('https://drive.google.com/open?id=' + drive).drive, drive)
  assert.equal(
    driveUrl(driveLink(link), 'preview'),
    'https://drive.google.com/file/d/' + drive + '/preview?resourcekey=0-key',
  )
  assert.equal(
    driveUrl(driveLink(link), 'download'),
    'https://drive.google.com/uc?export=download&id=' + drive + '&resourcekey=0-key',
  )
})
test('Catalog is public, administration requires a session and same-origin writes', async (t) => {
  const { call, login, catalog } = library(t)
  const listing = await catalog()
  assert.equal(listing.books.length, 0)
  assert.equal(listing.books.filter((b) => b.featured).length, 0)
  assert.equal((await call('admin')).status, 401)
  assert.equal((await call('save', entry)).status, 401)
  await login()
  assert.equal((await call('admin')).status, 200)
  assert.equal((await call('category', { name: 'Travel' }, 'https://other.example')).status, 403)
  await call('logout', {})
  assert.equal((await call('admin')).status, 401)
})
test('Admin attempts are limited within a time window', async (t) => {
  const { call } = library(t)
  for (let i = 0; i < 8; i++) assert.equal((await call('login', { key: 'invalid' })).status, 401)
  assert.equal((await call('login', { key: 'invalid' })).status, 429)
})
test('Publish, update, rename, record downloads, remove cover and delete category', async (t) => {
  const { call, login, catalog } = library(t)
  await login()
  const cover = Buffer.from(sampleCover.split(',')[1], 'base64')
  assert.equal((await call('save', { ...entry, confirmed: false })).status, 400)
  assert.equal((await call('save', { ...entry, link: 'unavailable' })).status, 400)
  assert.equal(
    (await call('save', { ...entry, cover: sampleCover, year: 2010, featured: true })).status,
    200,
  )
  const book = (await catalog()).books[0]
  assert.equal(book.title, entry.title)
  assert.deepEqual(Buffer.from(await (await call('cover/' + book.id)).arrayBuffer()), cover)
  assert.equal((await call('category', { name: entry.category, remove: true })).status, 400)
  await call('save', { ...entry, id: book.id, title: 'Edited' })
  await call('category', { name: entry.category, next: 'Other' })
  await call('download', { id: book.id })
  await call('download', { id: book.id })
  const changed = (await catalog()).books[0]
  assert.equal(changed.downloads, 1)
  assert.equal(changed.category, 'Other')
  assert.equal(changed.title, 'Edited')
  assert.equal(changed.featured, 0)
  await call('remove', { id: book.id })
  assert.equal((await call('cover/' + book.id)).status, 404)
  await call('category', { name: 'Other', remove: true })
  assert.equal((await catalog()).categories.includes('Other'), false)
  assert.equal((await catalog()).books.length, 0)
})
test('Bulk publish is atomic and enforces unique PDF IDs', async (t) => {
  const { call, login, catalog } = library(t)
  await login()
  assert.equal((await call('save', { confirmed: true, books: [entry, entry] })).status, 409)
  assert.equal((await catalog()).books.length, 0)
  assert.equal(
    (
      await call('save', {
        confirmed: true,
        books: [entry, { ...entry, title: 'Second', link: link.replace('demo', 'book') }],
      })
    ).status,
    200,
  )
  assert.equal((await catalog()).books.length, 2)
})
test('Catalog entries without files have no PDF, source or download count', async (t) => {
  const { call, login, catalog } = library(t)
  await login()
  const item = { ...entry, link: undefined, catalogOnly: true, pages: 20 }
  assert.equal((await call('save', item)).status, 200)
  const [book] = (await catalog()).books
  assert.equal(book.catalogOnly, 1)
  assert.equal(book.drive, null)
  assert.equal(book.pages, 20)
  assert.equal((await call('pdf/' + book.id)).status, 404)
  await call('download', { id: book.id })
  assert.equal((await catalog()).books[0].downloads, 0)
})

test('Reference prices require a currency and an HTTPS source', async (t) => {
  const { call, login, catalog } = library(t)
  await login()
  const ref = { ...entry, price: '₹250', priceSource: 'https://publisher.example/book' }
  assert.equal((await call('save', { ...ref, priceSource: '' })).status, 400)
  assert.equal(
    (await call('save', { ...ref, priceSource: 'http://publisher.example/book' })).status,
    400,
  )
  assert.equal((await call('save', { ...ref, price: '250' })).status, 400)
  assert.equal((await call('save', ref)).status, 200)
  const [book] = (await catalog()).books
  assert.equal(book.price, '₹250')
  assert.equal(book.priceLabel, 'Print price')
  assert.equal(book.priceSource, ref.priceSource)
})

test('A direct PDF requires permission, survives edits and is removed with its record', async (t) => {
  const { call, login, catalog } = library(t)
  const bytes = '%PDF-1.7\nTest document\n%%EOF'
  const details = { ...entry, link: undefined, pages: 2 }
  function upload(info = details, content = bytes) {
    const fd = new FormData()
    fd.append('details', JSON.stringify(info))
    fd.append('pdf', new Blob([content], { type: 'application/pdf' }), 'study.pdf')
    return call('save', fd)
  }
  assert.equal((await upload()).status, 401)
  await login()
  assert.equal((await upload({ ...details, confirmed: false })).status, 400)
  assert.equal((await upload(details, 'incomplete PDF data')).status, 400)
  assert.equal((await upload()).status, 200)
  const [book] = (await catalog()).books
  assert.equal(book.pages, 2)
  assert.equal(book.catalogOnly, 0)
  assert.equal(book.objectKey, undefined)
  const route = 'pdf/' + book.id
  const pdf = await call(route)
  assert.equal(pdf.headers.get('content-type'), 'application/pdf')
  assert.equal(await pdf.text(), bytes)
  assert.equal((await call('save', { ...details, id: book.id, title: 'Other' })).status, 200)
  assert.equal(await (await call(route)).text(), bytes)
  assert.equal((await call('remove', { id: book.id })).status, 200)
  assert.equal((await call(route)).status, 404)
})

const bookRequest = () => ({ title: 'Linear Algebra', requester: 'Anita', clientId: randomUUID() })

test('Readers can submit book requests but only admins can view them and their covers', async (t) => {
  const { call, login, catalog } = library(t)
  const form = { ...bookRequest(), author: 'Gilbert Strang', cover: sampleCover }
  const listing = await catalog()
  assert.deepEqual(await (await call('requests', form)).json(), { ok: true })
  assert.equal((await call('requests')).status, 401)
  assert.deepEqual(await catalog(), listing)
  await login()
  const inbox = await call('requests')
  assert.match(inbox.headers.get('cache-control'), /no-store/)
  const {
    requests: [item],
    total,
    newCount,
  } = await inbox.json()
  assert.equal(total, 1)
  assert.equal(newCount, 1)
  assert.equal(item.title, form.title)
  assert.equal(item.author, form.author)
  assert.equal(item.requester, form.requester)
  assert.equal(item.status, 'new')
  assert.equal(item.hasCover, true)
  assert.equal(item.cover, undefined)
  assert(item.created > 0)
  const imagePath = 'requests/' + item.id + '/cover'
  const img = await call(imagePath)
  assert.equal(img.headers.get('content-type'), 'image/webp')
  assert.match(img.headers.get('cache-control'), /no-store/)
  assert.equal(
    'data:image/webp;base64,' + Buffer.from(await img.arrayBuffer()).toString('base64'),
    sampleCover,
  )
  await call('logout', {})
  assert.equal((await call(imagePath)).status, 401)
  assert.equal((await call('cover/' + item.id)).status, 404)
  assert.equal((await call('requests/status', { id: item.id, status: 'closed' })).status, 401)
})

test('Check request origin, names, lengths, IDs and WebP dimensions before accepting a submission', async (t) => {
  const { call } = library(t)
  assert.equal((await call('requests', bookRequest(), 'https://other.example')).status, 403)
  const wide = Buffer.from(sampleCover.split(',')[1], 'base64')
  wide.writeUInt16LE(1025, 26)
  for (const bad of [
    { title: '   ' },
    { requester: undefined },
    { clientId: 'invalid' },
    { title: 'x'.repeat(181) },
    { requester: 'a'.repeat(101) },
    { author: 'b'.repeat(111) },
    { cover: 'data:image/png;base64,AAAA' },
    { cover: sampleCover.slice(0, -8) },
    { cover: 'data:image/webp;base64,' + wide.toString('base64') },
    { cover: 'data:image/webp;base64,' + 'A'.repeat(190000) },
  ])
    assert.equal((await call('requests', { ...bookRequest(), ...bad })).status, 400, Object.keys(bad)[0])
})

test('Duplicate submissions are free retries and a busy network does not block others', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1800000000000 })
  const { call, login } = library(t)
  const first = bookRequest()
  for (let i = 0; i < 8; i++) assert.equal((await call('requests', first)).status, 200)
  for (let i = 0; i < 5; i++) assert.equal((await call('requests', bookRequest())).status, 200)
  assert.equal((await call('requests', bookRequest())).status, 429)
  assert.equal((await call('requests', first)).status, 200)
  assert.equal((await call('requests', bookRequest(), undefined, '192.0.2.2')).status, 200)
  t.mock.timers.tick(601000)
  assert.equal((await call('requests', bookRequest())).status, 200)
  await login()
  assert.equal((await (await call('requests')).json()).total, 8)
})

test('The inbox paginates newest first and tracks new request counts across searches and status changes', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1800000000000 })
  const { call, login } = library(t)
  const page = async (params) => await (await call('requests?' + params)).json()
  for (let i = 1; i <= 21; i++) {
    t.mock.timers.tick(1000)
    const form = {
      ...bookRequest(),
      title: 'Book ' + i,
      ...(i === 1 ? { author: 'Sharma', requester: 'Vijay' } : {}),
    }
    assert.equal((await call('requests', form, undefined, '192.0.2.' + i)).status, 200)
  }
  await login()
  assert.equal((await (await call('admin')).json()).newCount, 21)
  const first = await page('status=all&page=1')
  assert.equal(first.requests.length, 20)
  assert.equal(first.total, 21)
  const item = first.requests[0]
  assert.equal(item.title, 'Book 21')
  assert.equal(item.author, '')
  assert.equal(item.hasCover, false)
  assert.equal((await call('requests/' + item.id + '/cover')).status, 404)
  const last = await page('page=2')
  assert.deepEqual(
    last.requests.map((r) => r.title),
    ['Book 1'],
  )
  for (const q of ['vijay', 'SHARMA', 'book%2021']) assert.equal((await page('q=' + q)).total, 1)
  const change = (status, id = item.id) => call('requests/status', { id, status })
  assert.equal((await change('invalid')).status, 400)
  assert.equal((await change('reviewing', randomUUID())).status, 404)
  for (const status of ['reviewing', 'fulfilled', 'closed']) {
    assert.equal((await change(status)).status, 200)
    const filtered = await page('status=' + status + '&q=21')
    assert.equal(filtered.total, 1)
    assert.equal(filtered.requests[0].id, item.id)
    assert.equal(filtered.requests[0].status, status)
    assert.equal(filtered.newCount, 20)
  }
  assert.equal((await (await call('admin')).json()).newCount, 20)
  assert.equal((await page('status=new')).total, 20)
})
test('Drive reader streams only a published file or a signed-in preview, with bounded ranges', async (t) => {
  const { call, login, catalog } = library(t)
  const preview = 'drive-preview?' + new URLSearchParams({ link })
  assert.equal((await call(preview)).status, 401)
  await login()
  assert.equal((await call('save', entry)).status, 200)
  const [book] = (await catalog()).books
  const endpoint = 'pdf/' + book.id
  let response = () =>
    new Response(new Uint8Array(8), {
      status: 206,
      headers: {
        'content-type': 'application/octet-stream',
        'content-range': 'bytes 4-11/256',
        'content-length': '8',
      },
    })
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url.origin, 'https://drive.usercontent.google.com')
    assert.equal(url.searchParams.get('id'), drive)
    assert.equal(url.searchParams.get('resourcekey'), '0-key')
    assert.equal(opts.headers.Range, 'bytes=4-11')
    assert.equal(opts.headers.Cookie, undefined)
    assert.equal(opts.redirect, 'manual')
    return response()
  })
  assert.equal((await call(preview, undefined, undefined, undefined, 'bytes=4-11')).status, 206)
  await call('logout', {})
  assert.equal((await call(endpoint)).status, 416)
  const range = (r) => call(endpoint, undefined, undefined, undefined, r)
  for (const invalid of ['bytes=1-0', 'bytes=1-2,4-5', 'bytes=0-99999999'])
    assert.equal((await range(invalid)).status, 416)
  assert.equal(fetchMock.mock.callCount(), 1)
  const content = await range('bytes=4-11')
  assert.equal(content.status, 206)
  assert.equal(content.headers.get('content-range'), 'bytes 4-11/256')
  assert.equal(content.headers.get('content-type'), 'application/pdf')
  assert.equal((await content.arrayBuffer()).byteLength, 8)
  response = () => new Response('Access required', { headers: { 'content-type': 'text/html' } })
  assert.equal((await range('bytes=4-11')).status, 502)
  response = () =>
    new Response(new Uint8Array(8), {
      status: 206,
      headers: { 'content-type': 'application/pdf', 'content-range': 'bytes 0-7/256' },
    })
  assert.equal((await range('bytes=4-11')).status, 502)
})

test('Pages serves the studio separately, prevents caching and keeps library links public', async () => {
  const base = 'https://studybookstore.pages.dev'
  const env = {
    ASSETS: {
      fetch: async (req) =>
        new Response(new URL(req.url).pathname, { headers: { 'Content-Type': 'text/html' } }),
    },
  }
  const get = (path) => worker.fetch(new Request(base + path), env)
  for (const path of ['/studio', '/studio/index.html']) {
    assert.equal((await get(path)).headers.get('Location'), base + '/studio/')
  }
  const studio = await get('/studio/')
  assert.equal(await studio.text(), '/studio/')
  assert.match(studio.headers.get('Cache-Control'), /no-store/)
  assert.match(studio.headers.get('X-Robots-Tag'), /noindex/)
  assert.equal(studio.headers.get('Content-Type'), 'text/html')
  assert.equal((await get('/admin')).headers.get('Location'), base + '/')
  for (const path of ['/library', '/recent', '/bookmarks']) {
    assert.equal(await (await get(path)).text(), path)
    const old = await worker.fetch(new Request('https://bookstore-vikas.pages.dev' + path), env)
    assert.equal(old.headers.get('Location'), base + path)
  }
})

test('Drive uses first-page thumbnails unless a custom cover is set', () => {
  const book = { id: 'book', drive }
  assert.equal(coverUrl(book), 'https://lh3.googleusercontent.com/d/' + drive + '=w480')
  assert.equal(coverUrl({ ...book, coverVersion: 'x' }), '/api/cover/book?v=x')
  assert.equal(coverUrl({ ...book, catalogOnly: 1 }), null)
  assert.equal(coverUrl({ ...book, drive: '../bad' }), null)
  assert.equal(coverUrl({ ...book, drive: null }), null)
})

test('a hosting move carries progress forward once and preserves newer Drive marks', () => {
  const values = new Map([
    ['bookstore:page:book', '28'],
    ['bookstore:marks:book', '[12]'],
    ['bookstore:marks:book@' + drive, '[27]'],
  ])
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
  migrateHostedProgress([{ id: 'book', drive }], storage)
  migrateHostedProgress([{ id: 'book', drive: 'different' }], storage)
  assert.equal(values.get('bookstore:page:book@' + drive), '28')
  assert.equal(values.get('bookstore:marks:book@' + drive), '[27]')
  assert.equal(values.size, 2)
})
