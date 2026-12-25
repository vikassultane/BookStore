import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import PDFDocument from 'pdfkit'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

// Use a fresh in-memory library and a real three-page PDF, including the PDF.js worker.
const key = randomUUID()
process.env.BOOKSTORE_TEST_KEY = key
const server = await preview({ preview: { host: '127.0.0.1', port: 4216, strictPort: true } })
const base = server.resolvedUrls.local[0]

async function seed(request) {
  const headers = { Origin: new URL(base).origin }
  const post = async (path, options) => {
    const response = await request.post(base + 'api/' + path, { headers, ...options })
    assert.equal(response.status(), 200, 'Local fixture setup failed for ' + path)
  }
  const pdf = new PDFDocument({ size: 'A5', margin: 40 })
  const chunks = []
  const ready = new Promise((resolve, reject) => {
    pdf.on('data', (chunk) => chunks.push(chunk))
    pdf.once('end', () => resolve(Buffer.concat(chunks)))
    pdf.once('error', reject)
  })
  for (const n of [1, 2, 3]) {
    if (n > 1) pdf.addPage()
    pdf.fontSize(30).text('Exercise ' + n)
    pdf.rect(40, 120, 100 * n, 160).fill('#105748')
  }
  pdf.end()
  const details = {
    title: 'Exercises',
    author: 'A. Reader',
    category: 'Math',
    pages: 3,
    confirmed: true,
  }
  await post('login', { data: { key } })
  await post('save', {
    multipart: {
      details: JSON.stringify(details),
      pdf: { name: 'exercises.pdf', mimeType: 'application/pdf', buffer: await ready },
    },
  })
  await post('logout', { data: {} })
}

let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' })
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
    reducedMotion: 'no-preference',
  })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const touch = await page.context().newCDPSession(page)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const number = page.locator('input[aria-label="Page number"]')
  const sheet = page.locator('.viewer .page-sheet')
  const overlay = page.locator('.turn-overlay')
  const atPage = async (n) => {
    await sheet.locator('canvas[aria-label*="Exercise ' + n + '"]').waitFor({ timeout: 15000 })
    await overlay.waitFor({ state: 'hidden' })
    assert.equal(await number.inputValue(), String(n))
  }

  // Send genuine touch input through the browser so touch-action, scrolling and
  // pointer cancellation behave like a phone. Work within the visible part of the sheet.
  async function drag(dx, dy = 0, { hold, slow = false, cancel = false } = {}) {
    const rect = await sheet.evaluate((el) => {
      const a = el.getBoundingClientRect()
      const b = el.closest('.viewer').getBoundingClientRect()
      const left = Math.max(a.left, b.left)
      const top = Math.max(a.top, b.top)
      return { left, top, w: Math.min(a.right, b.right) - left, h: Math.min(a.bottom, b.bottom) - top }
    })
    const send = (type, t) =>
      touch.send('Input.dispatchTouchEvent', {
        type,
        touchPoints:
          t === undefined
            ? []
            : [
                {
                  id: 1,
                  x: Math.round(rect.left + rect.w * (0.5 + dx * (t - 0.5))),
                  y: Math.round(rect.top + rect.h * (0.5 + dy * (t - 0.5))),
                },
              ],
      })
    await send('touchStart', 0)
    for (let i = 1; i <= 7; i++) {
      await send('touchMove', i / 7)
      if (slow) await page.waitForTimeout(45)
    }
    if (hold) await hold()
    await send(cancel ? 'touchCancel' : 'touchEnd')
  }

  // Use event timestamps for this time-sensitive gesture. An overloaded
  // test runner must not turn a double tap into two independent taps.
  async function doubleTap() {
    const time = Date.now() / 1000
    for (const offset of [0, 0.17]) {
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        timestamp: time + offset,
        touchPoints: [{ x: 210, y: 350, id: 1 }],
      })
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        timestamp: time + offset + 0.045,
        touchPoints: [],
      })
    }
  }
  await seed(page.request)
  await page.goto(base)
  await button('Read now').tap()
  await atPage(1)
  await drag(0.6)
  await atPage(1)
  await drag(-0.56, 0.04, {
    hold: async () => {
      await overlay.waitFor({ state: 'visible', timeout: 5000 })
      assert.equal(await number.inputValue(), '1', 'Do not commit while the finger is down')
    },
  })
  await atPage(2)
  await drag(-0.07, 0, { slow: true })
  await atPage(2)
  await drag(-0.41, 0, { cancel: true })
  await atPage(2)
  await drag(-0.02, -0.5)
  await atPage(2)
  await drag(0.64, 0, {
    hold: async () => await overlay.waitFor({ state: 'visible', timeout: 5000 }),
  })
  await atPage(1)
  console.log('Swipe in both directions, live page fold, vertical scroll and cancelled gestures passed.')

  await doubleTap()
  await page.getByText('175%', { exact: true }).waitFor()
  await page.waitForFunction(() => document.querySelector('.reader .viewer').scrollWidth > 400)
  await doubleTap()
  await page.waitForFunction(() => document.querySelector('.reader .viewer').scrollWidth <= 390)
  console.log('Double-tap zoom and restore passed.')
  await button('Zoom in').tap()
  await page.waitForFunction(() => {
    const viewer = document.querySelector('.reader .viewer')
    return viewer.scrollWidth > viewer.clientWidth
  })
  await drag(-0.6)
  await page.waitForFunction(() => document.querySelector('.reader .viewer').scrollLeft > 0)
  await atPage(1)
  await button('Reset zoom').tap()
  await page.waitForFunction(() => {
    const viewer = document.querySelector('.reader .viewer')
    return viewer.scrollWidth <= viewer.clientWidth
  })
  await button('Browse pages').tap()
  await page.locator('.navigator-modal').getByRole('button', { name: 'Go to page 3', exact: true }).tap()
  await atPage(3)
  await drag(-0.6)
  await atPage(3)
  // Chromium suppresses a tap immediately after a fling, even at a page boundary.
  await page.waitForTimeout(450)
  await button('Reading settings').tap()
  await button('Sepia').tap({ timeout: 6000 })
  await button('Slide').tap()
  await button('Done').tap()
  await page.locator('.tone-warm').waitFor()
  console.log('Zoom, pan, thumbnails, page boundaries and reading settings passed.')
  await drag(0.55)
  await atPage(2)
  await button('Focus mode').tap()
  await button('Exit focus mode').waitFor()
  assert.equal(await number.isVisible(), false)
  await page.waitForFunction(() => document.querySelector('.page-sheet').clientWidth === 390)
  await drag(0.57)
  await atPage(1)
  await button('Exit focus mode').tap()
  await number.waitFor()
  console.log('Slide and focus passed.')
  const bar = page.getByRole('slider', { name: 'Reading progress' })
  const box = await bar.boundingBox()
  await page.touchscreen.tap(box.x + box.width - 6, box.y + box.height / 2)
  await atPage(3)
  await button('Close reader').tap()
  await page.locator('.book').getByText('Page 3 of 3').waitFor()
  console.log('Progress slider and saved progress passed.')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await button('Read now').tap()
  await atPage(3)
  await page.locator('.tone-warm').waitFor()
  await button('Reading settings').tap()
  assert.equal(await button('Slide').getAttribute('aria-pressed'), 'true')
  await button('Done').tap()
  await drag(0.56, 0, {
    hold: async () => assert.equal(await overlay.isVisible(), false, 'Respect reduced motion'),
  })
  await atPage(2)
  await sheet.tap()
  await atPage(2)
  assert.deepEqual(errors, [])
  console.log('Resume, reduced motion, swipe and tap without turning passed.')
} finally {
  await browser?.close()
  await server.close()
}
