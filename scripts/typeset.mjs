import { createWriteStream, readFileSync, mkdirSync, existsSync, renameSync } from 'node:fs'
import { finished } from 'node:stream/promises'
import { gunzipSync } from 'node:zlib'
import PDFDocument from 'pdfkit'
import books from '../classics/books.json' with { type: 'json' }

mkdirSync('public/books', { recursive: true })
const heading =
  /^(chapter (?:[ivxlc]+|\d+)\b|letter \d+$|part [a-z]+—|the [a-z]+ book$|[ivxlc]+\.?$|(?:the )?(?:preface|introduction|epilogue|glossary|appendix|etymology|extracts)\.?$)/i
const serif = 'node_modules/@fontsource/source-serif-4/files/source-serif-4-latin-'
const sans = 'node_modules/@fontsource/source-sans-3/files/source-sans-3-latin-'
const ink = '#182b23',
  muted = '#486256'
for (const book of books) {
  const pdf = 'public/books/' + book.id + '.pdf'
  if (existsSync(pdf) && !process.argv.includes('--force')) continue
  const text = gunzipSync(readFileSync('classics/text/' + book.id + '.txt.gz')).toString()
  const doc = new PDFDocument({
    size: [396, 592],
    margin: 38,
    autoFirstPage: false,
    info: {
      Title: book.title,
      Author: book.author,
      Creator: 'BookStore',
      CreationDate: new Date('2026-01-01T00:00:00Z'),
    },
  })
  const out = createWriteStream(pdf + '.tmp')
  doc.pipe(out)
  doc.registerFont('body', serif + '400-normal.woff')
  doc.registerFont('head', serif + '600-normal.woff')
  doc.registerFont('label', sans + '600-normal.woff')
  doc.registerFont('fallback', 'classics/fonts/DejaVuSans-Greek-Hebrew.ttf')
  let n = 0
  doc.on('pageAdded', () => {
    n++
    const { x, y } = doc
    const m = doc.page.margins.bottom
    doc.page.margins.bottom = 0
    doc
      .font('label')
      .fontSize(9)
      .fillColor(muted)
      .text((n % 2 ? book.title : book.author).toUpperCase(), 30, 15, {
        width: 336,
        align: 'center',
        characterSpacing: 1,
      })
      .text(String(n), 38, 565, { width: 320, align: 'center' })
    doc.page.margins.bottom = m
    doc.x = x
    doc.y = y
    doc.font('body').fontSize(12.4).fillColor(ink)
  })
  doc.addPage()
  doc.font('head').fontSize(26).text(book.title, { align: 'center' })
  doc.font('label').fontSize(13).fillColor(muted).text(book.author, { align: 'center' })
  doc.moveDown(0.85)
  for (const par of text.split(/\n\s*\n/)) {
    const s = par
      .replace(/[\u200e\u200f]/g, '')
      .replaceAll('_', '')
      .trim()
      .replace(/\s+/g, ' ')
      .replaceAll('--', '—')
    if (!s) continue
    const numberedTitle = ['35', '120', '1661'].includes(book.id) && /^[IVXL]+\.? [A-Z]/.test(s)
    if (s.length < 88 && (heading.test(s) || numberedTitle)) {
      if (doc.y > 426) doc.addPage()
      doc.moveDown(0.5)
      doc.outline.addItem(s)
      doc.fillColor(muted).font('head').fontSize(15).text(s, { align: 'center', paragraphGap: 11 })
    } else {
      const runs = s.split(/([\u0370-\u03ff\u0590-\u05ff\u1f00-\u1fff]+)/)
      runs.forEach((run, index) => {
        const foreign = index % 2 === 1
        doc
          .fillColor(ink)
          .font(foreign ? 'fallback' : 'body')
          .fontSize(foreign ? 11.5 : 12.4)
          .text(run, { continued: index < runs.length - 1, lineGap: 1.4, paragraphGap: 7 })
      })
    }
  }
  doc.end()
  await finished(out)
  renameSync(pdf + '.tmp', pdf)
  console.log(book.title, n + ' pages')
}
