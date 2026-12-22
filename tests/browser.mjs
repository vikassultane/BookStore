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
async function samplePDF(large = false) {
  const doc = new PDFDocument({ size: 'A5', compress: !large })
  const parts = []
  doc.on('data', (chunk) => parts.push(chunk))
  const done = new Promise((resolve, reject) =>
    doc.once('end', () => resolve(Buffer.concat(parts))).once('error', reject),
  )
  doc.fontSize(24).text('Linear Algebra')
  doc.addPage().text('Matrix operations')
  if (large) doc.file(Buffer.alloc(22 * 1024 * 1024), { name: 'Appendix.bin' })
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
  await page.setViewportSize({ width: 375, height: 800 })
  const requestButton = button('Request a book', page.locator('header'))
  await requestButton.click()
  await click('Send request', dialog)
  assert.equal((await dialog.locator(':invalid').count()) > 0, true)
  await fill('Book name', 'Computer Networks')
  await fill('Your name', 'Arjun')
  await click('Send request', dialog)
  await dialog.getByText('Request sent', { exact: true }).waitFor()
  await click('Done')
  await page.getByLabel('Search books, authors, subjects').fill('Advanced Mathematics')
  await click('Request a book', page.locator('.empty'))
  assert.equal(await dialog.getByLabel('Book name').inputValue(), 'Advanced Mathematics')
  await fill('Author (optional)', 'A. Reader')
  await fill('Your name', 'Mira')
  const image = dialog.getByLabel('Cover image')
  await image.setInputFiles({
    name: 'invalid.png',
    mimeType: 'image/png',
    buffer: Buffer.from('no image'),
  })
  await dialog.getByRole('alert').waitFor()
  await image.setInputFiles('public/campus.webp')
  await dialog.getByAltText('Cover preview').waitFor()
  await click('Remove cover')
  // Exercise the encoder fallback for browsers that can only export JPEG or PNG.
  await page.evaluate(() => {
    const native = HTMLCanvasElement.prototype.toDataURL
    HTMLCanvasElement.prototype.toDataURL = function () {
      HTMLCanvasElement.prototype.toDataURL = native
      return native.call(this, 'image/png')
    }
  })
  await image.setInputFiles('public/campus.webp')
  await dialog.getByAltText('Cover preview').waitFor()
  await click('Send request', dialog)
  await dialog.getByText('Request sent', { exact: true }).waitFor()
  await click('Done')
  await click('Clear search')
  assert.equal((await page.request.get(base + 'api/requests')).status(), 401)
  console.log(
    'Book requests with and without an image, validation, search prefill, cover preview and privacy passed.',
  )
  await page.setViewportSize({ width: 1366, height: 920 })
  const menu = button('Reader menu')
  await menu.click({ clickCount: 2, delay: 45 })
  assert.equal(await page.getByLabel('Admin key').count(), 0)
  await menu.click()
  await page.getByLabel('Admin key').fill(testKey)
  await click('Sign in')
  await click('Requests')
  await page.locator('.inbox-item').nth(1).waitFor()
  assert.equal(await page.locator('.inbox-count').textContent(), '2')
  assert.equal(await page.locator('.inbox-item').count(), 2)
  await click('View cover for Advanced Mathematics')
  await dialog.locator('img').evaluate((img) => img.decode())
  await click('Close')
  await page.getByLabel('Status for Advanced Mathematics').selectOption('reviewing')
  await page.getByText('Status updated to Reviewing.').waitFor()
  assert.equal(await page.locator('.inbox-count').textContent(), '1')
  await page.getByLabel('Search requests').fill('arjun')
  await page
    .locator('.inbox-item')
    .filter({ hasText: 'Advanced Mathematics' })
    .waitFor({ state: 'detached' })
  assert.equal(await page.locator('.inbox-item').count(), 1)
  await page.getByLabel('Filter by status').selectOption('reviewing')
  await click('Clear filters')
  await page.locator('.inbox-item').nth(1).waitFor()
  assert.equal(await page.getByLabel('Status for Advanced Mathematics').inputValue(), 'reviewing')
  await click('Books')
  console.log('Admin request inbox, preview, status changes, counts and filters passed.')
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
  const driveBytes = await samplePDF(true)
  assert(driveBytes.length > 22 * 1024 * 1024)
  let bytesSent = 0
  async function drivePart(route) {
    const range = route.request().headers().range
    const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(range)
    const end = Math.min(Number(b) + 1, driveBytes.length)
    const part = driveBytes.subarray(Number(a), end)
    assert(part.length <= 2 * 1024 * 1024)
    bytesSent += part.length
    await route.fulfill({
      status: 206,
      headers: {
        'content-type': 'application/pdf',
        'content-range': 'bytes ' + a + '-' + (end - 1) + '/' + driveBytes.length,
      },
      body: part,
    })
  }
  await page.route('**/api/drive-preview?*', drivePart)
  await click('Google Drive', dialog)
  await page
    .getByLabel('Google Drive PDF link')
    .fill('https://drive.google.com/file/d/1exampleFile1234567890/view')
  await click('Check PDF', dialog)
  await dialog.getByText(/Reader ready/).waitFor()
  assert.equal(await dialog.getByLabel('Pages', { exact: true }).inputValue(), '2')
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
  const driveBook = (await (await page.request.get(base + 'api/catalog')).json()).books.find(
    (b) => b.title === 'First',
  )
  const driveCard = page.locator('.book').filter({ hasText: 'First' })
  const path = '**/api/pdf/' + driveBook.id
  bytesSent = 0
  await page.route(path, drivePart)
  await click('Read now', driveCard)
  await visible('canvas[aria-label*="Linear Algebra"]')
  assert.equal(await page.locator('iframe').count(), 0)
  await click('Next page')
  await visible('canvas[aria-label*="Matrix operations"]')
  await click('Page bookmarks')
  await click('Bookmark page 2')
  await click('Close', page.locator('.marks-modal'))
  await click('Close reader')
  assert(bytesSent < driveBytes.length)
  await page.reload()
  await driveCard.getByText('Page 2 of 2').waitFor()
  await click('Read now', driveCard)
  await visible('canvas[aria-label*="Matrix operations"]')
  await click('Page bookmarks')
  await button('Remove bookmark from page 2').waitFor()
  await click('Close', page.locator('.marks-modal'))
  await click('Close reader')
  await page.route(path, (route) => route.fulfill({ status: 502, body: 'Not available' }), { times: 1 })
  await click('Read now', driveCard)
  await click('Try again')
  await visible('canvas[aria-label*="Matrix operations"]')
  await click('Close reader')
  console.log('Drive preview, range loading, resume, cover progress, bookmarks and retry passed.')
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
  await click('Page bookmarks')
  await click('Bookmark page 1')
  await click('Close', page.locator('.marks-modal'))
  await click('Next page')
  await visible('canvas[aria-label*="Matrix operations"]')
  await click('Zoom in')
  assert.equal(await page.getByRole('spinbutton').inputValue(), '2')
  await click('Close reader')
  await page.getByText('Page 2 of 2').waitFor()
  await page.reload()
  await click('Read now')
  await visible('canvas[aria-label*="Matrix operations"]')
  assert.equal(await page.getByRole('spinbutton').inputValue(), '2')
  await page.setViewportSize({ width: 320, height: 800 })
  await click('Page bookmarks')
  await click('Page 1')
  await visible('canvas[aria-label*="Linear Algebra"]')
  await click('Page bookmarks')
  await click('Remove bookmark from page 1')
  await page.keyboard.press('Escape')
  await click('Close reader')
  console.log('Page bookmarks, reading progress and jump to saved page passed.')
  console.log('Responsive layout, themes, search, filters, library, download and reader passed.')
  assert.deepEqual(errors, [])
} catch (e) {
  console.error((await page.locator('body').innerText()).slice(-500), errors)
  throw e
} finally {
  await browser.close()
  await server.close()
}
