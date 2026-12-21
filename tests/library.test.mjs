import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { api } from '../server/worker.ts'
import { localDB } from '../scripts/local-db.mjs'
import { driveLink, driveUrl } from '../src/model.ts'
const drive = '1demo_7890123456789012345678'
const link = 'https://drive.google.com/file/d/' + drive + '/view?usp=sharing&resourcekey=0-key'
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
  const call = async (path, data, origin = 'https://test.example') => {
    const response = await api(
      new Request('https://test.example/api/' + path, {
        method: data ? 'POST' : 'GET',
        body: data instanceof FormData ? data : data ? JSON.stringify(data) : undefined,
        headers:
          data instanceof FormData
            ? { origin, cookie, 'content-length': '512' }
            : { origin, cookie, 'Content-Type': 'application/json' },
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
  const cover = Buffer.from(
    'UklGRjgAAABXRUJQVlA4ICwAAACQAQCdASoEAAUAAgA0JaACdLoAA5gA/vmTb/+QH/+QH/+QH/8gP+IXeyAwAA==',
    'base64',
  )
  const data = 'data:image/webp;base64,' + cover.toString('base64')
  assert.equal((await call('save', { ...entry, confirmed: false })).status, 400)
  assert.equal((await call('save', { ...entry, link: 'unavailable' })).status, 400)
  assert.equal((await call('save', { ...entry, cover: data, year: 2010, featured: true })).status, 200)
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
