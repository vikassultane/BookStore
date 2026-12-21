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
try {
  await page.goto(server.resolvedUrls.local[0])
  await visible('.book')
  assert.equal(await page.locator('.book').count(), 12)
  await click('Next book')
  assert.equal(await page.locator('h1').innerText(), 'Moby-Dick')
  await click('Previous book')
  await click('Save book', page.locator('.hero'))
  await click('My Library')
  await visible('.book')
  assert.equal(await page.locator('.book').count(), 1)
  await page.reload()
  await visible('.book')
  await click('Discover')
  const search = page.getByRole('textbox', { name: 'Search books, authors' })
  await search.fill('austen')
  assert.equal(await page.locator('.book').count(), 1)
  await click('Clear search')
  await click('Adventure')
  assert.equal(await page.locator('.book').count(), 3)
  await click('All Books')
  await click('Filters')
  await dialog.getByRole('combobox', { name: 'Author' }).selectOption('Bram Stoker')
  await click('Apply filters')
  await click('List view')
  assert.equal(await page.locator('.list .book').count(), 1)
  await click('Details for Dracula')
  const downloading = page.waitForEvent('download')
  await dialog.getByRole('link', { name: 'Download PDF' }).click()
  assert.equal(
    readFileSync(await (await downloading).path())
      .subarray(0, 4)
      .toString(),
    '%PDF',
  )
  await click('Close')
  await click('Discover')
  await click('Grid view')
  await click('Read now', page.locator('.hero'))
  await visible('canvas[aria-label*="Buck"]')
  await click('Next page')
  await click('Zoom in')
  assert.equal(await page.getByRole('spinbutton').inputValue(), '2')
  await click('Close reader')
  await click('Read now', page.locator('.hero'))
  await visible('canvas[aria-label]')
  assert.equal(await page.getByRole('spinbutton').inputValue(), '2')
  await click('Close reader')
  console.log('Reading, downloads, search, filters, carousel and saved library passed.')
  for (const width of [320, 390, 600, 768, 900, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 830 })
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    assert(
      await page.evaluate(() => {
        const { top, bottom } = document.querySelector('.hero').getBoundingClientRect()
        const b = document.querySelector('.hardback').getBoundingClientRect()
        return b.top >= top && b.bottom <= bottom
      }),
    )
  }
  await page.setViewportSize({ width: 390, height: 830 })
  await click('Switch to dark mode')
  await click('Reader menu')
  await click('Admin panel', page.locator('.popup'))
  await page.getByLabel('Admin key').fill(testKey)
  await click('Sign in')
  await click('Add book')
  await page
    .getByLabel('Google Drive PDF link')
    .fill('https://drive.google.com/file/d/1exampleFile1234567890/view')
  for (const [label, value] of [
    ['Title', 'Example'],
    ['Author', 'A Reader'],
    ['Category', 'Stories'],
  ]) {
    await dialog.getByLabel(label, { exact: true }).fill(value)
  }
  await dialog.locator('input[type=file]').setInputFiles('public/covers/11.webp')
  await dialog.locator('[name=confirmed]').check()
  await click('Publish book')
  await click('Edit Example')
  await dialog.getByLabel('Title', { exact: true }).fill('Updated')
  await click('Save changes')
  await click('Remove Updated')
  await click('Remove book')
  await page.getByText('Removed from the catalog.').waitFor()
  await click('Bulk add')
  await dialog
    .locator('textarea')
    .fill(
      'First | Author One | Fiction | https://drive.google.com/open?id=1example00000001\nSecond | Author Two | Fiction | https://drive.google.com/open?id=1example00000002',
    )
  await dialog.locator('[name=confirmed]').check()
  await click('Publish books')
  await button('Edit Second').waitFor()
  await click('Sign out')
  await button('Sign in').waitFor()
  console.log('Responsive layouts, dark theme and mobile admin workflow passed.')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
