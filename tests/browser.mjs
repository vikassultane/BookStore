import PDFDocument from 'pdfkit'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

const testKey = randomUUID()
process.env.BOOKSTORE_TEST_KEY = testKey
const server = await preview({ preview: { host: '127.0.0.1', port: 4215 } })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
})
const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1366, height: 920 } })
page.setDefaultTimeout(30000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const button = (name, root = page) => root.getByRole('button', { name, exact: true })
const click = (name, root = page) => button(name, root).click()
const dialog = page.locator('dialog')
const visible = async (selector) => page.locator(selector).first().waitFor({ state: 'visible' })
async function samplePDF() {
  const doc = new PDFDocument({ size: 'A5' })
  const parts = []
  doc.on('data', (chunk) => parts.push(chunk))
  const done = new Promise((resolve, reject) =>
    doc.once('end', () => resolve(Buffer.concat(parts))).once('error', reject),
  )
  doc.fontSize(24).text('Linear Algebra')
  doc.addPage().text('Matrix operations')
  doc.end()
  return done
}
const fill = (field, value) => dialog.getByLabel(field, { exact: true }).fill(value)
try {
  const base = server.resolvedUrls.local[0]
  await page.goto(base + 'admin')
  await visible('.campus')
  assert.equal(await page.getByLabel('Admin key').count(), 0)
  assert.equal(new URL(page.url()).pathname, '/')
  const menu = button('Reader menu')
  await menu.click({ clickCount: 2, delay: 45 })
  assert.equal(await page.getByLabel('Admin key').count(), 0)
  await menu.click()
  await page.getByLabel('Admin key').fill(testKey)
  await click('Sign in')
  await click('Add book')
  const bytes = await samplePDF()
  await dialog
    .locator('input[name=pdf]')
    .setInputFiles({ name: 'algebra.pdf', mimeType: 'application/pdf', buffer: bytes })
  await fill('Title', 'Algebra')
  await fill('Author', 'A. Researcher')
  await fill('Category', 'Mathematics')
  await fill('Reference price', '₹250')
  await fill('Price source', 'https://publisher.example/book')
  await dialog.locator('[name=confirmed]').check()
  await click('Publish book')
  await click('Edit Algebra')
  await fill('Title', 'Linear Algebra')
  await click('Save changes')
  await button('Edit Linear Algebra').waitFor()
  const info = await (await page.request.get(base + 'api/catalog')).json()
  assert.equal(info.books[0].pages, 2)
  assert(info.books[0].coverVersion)
  console.log('Hidden sign-in, direct upload, automatic cover and book edits passed.')
  await page.setViewportSize({ width: 390, height: 815 })
  await click('Add book')
  await click('Google Drive', dialog)
  await page
    .getByLabel('Google Drive PDF link')
    .fill('https://drive.google.com/file/d/1exampleFile1234567890/view')
  await fill('Title', 'Example')
  await fill('Author', 'A Reader')
  await fill('Category', 'Engineering')
  await dialog.locator('[name=confirmed]').check()
  await click('Publish book')
  await click('Remove Example')
  await click('Remove book')
  await page.getByText('Removed from the catalog.').waitFor()
  await click('Bulk add')
  await dialog
    .locator('textarea')
    .fill(
      'First | Author One | Engineering | https://drive.google.com/open?id=1example00000001\nSecond | Author Two | Engineering | https://drive.google.com/open?id=1example00000002',
    )
  await dialog.locator('[name=confirmed]').check()
  await click('Publish books')
  await button('Edit Second').waitFor()
  await click('Sign out')
  await button('Sign in').waitFor()
  await click('Library')
  await visible('.book')
  assert.equal(await page.locator('.book').count(), 3)
  console.log('Mobile administration, Drive publishing and sign out passed.')
  for (const width of [320, 390, 600, 768, 900, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 830 })
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  }
  await click('Switch to dark mode')
  await click('Switch to light mode')
  await click('Engineering')
  assert.equal(await page.locator('.book').count(), 2)
  await click('All books')
  const search = page.getByLabel('Search books, authors, subjects')
  await search.fill('algebra')
  assert.equal(await page.locator('.book').count(), 1)
  await click('Clear search')
  await click('Filters')
  await dialog.getByRole('combobox', { name: 'Author' }).selectOption('A. Researcher')
  await click('Apply filters')
  await click('List view')
  assert.equal(await page.locator('.list .book').count(), 1)
  await click('Save book')
  await click('My Library')
  await visible('.book')
  await page.reload()
  await visible('.book')
  assert.equal(await page.locator('.book').count(), 1)
  await click('Grid view')
  await click('Details for Linear Algebra')
  assert.equal(
    await dialog.getByText('Print price ₹250').getAttribute('href'),
    'https://publisher.example/book',
  )
  await dialog.locator('img').evaluate((el) => el.decode())
  const downloading = page.waitForEvent('download')
  await dialog.getByRole('link', { name: 'Download PDF' }).click()
  const downloaded = await downloading
  assert.equal(downloaded.suggestedFilename(), 'Linear Algebra.pdf')
  assert.deepEqual(readFileSync(await downloaded.path()), bytes)
  await click('Read now', dialog)
  await visible('canvas[aria-label*="Linear Algebra"]')
  await click('Next page')
  await visible('canvas[aria-label*="Matrix operations"]')
  await click('Zoom in')
  assert.equal(await page.getByRole('spinbutton').inputValue(), '2')
  await click('Close reader')
  await click('Read now')
  await visible('canvas[aria-label*="Matrix operations"]')
  assert.equal(await page.getByRole('spinbutton').inputValue(), '2')
  await click('Close reader')
  console.log('Responsive layout, themes, search, filters, library, download and reader passed.')
  assert.deepEqual(errors, [])
} catch (e) {
  console.error((await page.locator('body').innerText()).slice(-500), errors)
  throw e
} finally {
  await browser.close()
  await server.close()
}
