import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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
        body: data ? JSON.stringify(data) : undefined,
        headers: { origin, cookie, 'Content-Type': 'application/json' },
      }),
      db,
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
  assert.equal(listing.books.length, 12)
  assert.equal(listing.books.filter((b) => b.featured).length, 3)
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
  const cover = readFileSync('public/covers/215.webp')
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
  assert.equal((await catalog()).books.length, 12)
})
test('Bulk publish is atomic and enforces unique PDF IDs', async (t) => {
  const { call, login, catalog } = library(t)
  await login()
  assert.equal((await call('save', { confirmed: true, books: [entry, entry] })).status, 409)
  assert.equal((await catalog()).books.length, 12)
  assert.equal(
    (
      await call('save', {
        confirmed: true,
        books: [entry, { ...entry, title: 'Second', link: link.replace('demo', 'book') }],
      })
    ).status,
    200,
  )
  assert.equal((await catalog()).books.length, 14)
})
