import type { PDFDocumentLoadingTask } from 'pdfjs-dist'

const chunkSize = 2 * 1024 * 1024
const smallFile = 20 * 1024 * 1024

// Ask only for the bytes PDF.js needs. Google may return a sharing/quota page
// instead of a PDF, even for a valid file ID.
async function readPart(
  url: string,
  start: number,
  end: number,
  signal: AbortSignal,
  expected?: number,
) {
  const response = await fetch(url, {
    headers: { Range: 'bytes=' + start + '-' + (end - 1) },
    signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
  })
  const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') || '')
  const length = range ? Number(range[3]) : Number(response.headers.get('content-length'))
  const last = Math.min(end, length)
  if (
    !response.ok ||
    !Number.isSafeInteger(length) ||
    length <= start ||
    (expected && length !== expected) ||
    (range
      ? response.status !== 206 || Number(range[1]) !== start || Number(range[2]) !== last - 1
      : response.status !== 200 || start !== 0 || length > end)
  ) {
    await response.body?.cancel()
    throw Error('Drive did not provide the requested pages.')
  }
  const data = new Uint8Array(await response.arrayBuffer())
  if (
    data.length !== last - start ||
    (!start && !new TextDecoder().decode(data.subarray(0, 1024)).includes('%PDF-'))
  )
    throw Error('Invalid PDF response.')
  return { data, length }
}

export async function openDrivePdf(
  module: typeof import('pdfjs-dist'),
  url: string,
  controller: AbortController,
  onError: () => void,
  onProgress?: (percent: number) => void,
) {
  const { signal } = controller
  const { data, length } = await readPart(url, 0, chunkSize, signal)
  signal.throwIfAborted()
  if (length === data.byteLength) return { job: module.getDocument({ data }), length }
  // Some PDFs have cross-reference tables spread throughout the file. For
  // small books, finish in at most three parallel reads instead of many
  // consecutive round trips to Drive. Larger books stay on demand.
  if (length <= smallFile) {
    const buffer = new Uint8Array(length)
    buffer.set(data)
    let received = data.length
    onProgress?.(Math.round((100 * received) / length))
    async function fill(start: number) {
      const part = await readPart(url, start, Math.min(length, start + 3 * chunkSize), signal, length)
      buffer.set(part.data, start)
      received += part.data.length
      onProgress?.(Math.round((100 * received) / length))
    }
    const pending = []
    for (let start = data.length; start < length; start += 3 * chunkSize) pending.push(fill(start))
    try {
      await Promise.all(pending)
    } catch (error) {
      controller.abort()
      throw error
    }
    signal.throwIfAborted()
    return { job: module.getDocument({ data: buffer }), length }
  }
  let job: PDFDocumentLoadingTask
  class DriveTransport extends module.PDFDataRangeTransport {
    override requestDataRange(begin: number, end: number) {
      void this.read(begin, end).catch(() => {
        if (signal.aborted) return
        onError()
        controller.abort()
        void job.destroy()
      })
    }
    async read(begin: number, end: number) {
      // PDF.js can coalesce adjacent ranges. Split those for the bounded API.
      const bytes = new Uint8Array(end - begin)
      for (let pos = begin; pos < end; pos += chunkSize) {
        const part = await readPart(url, pos, Math.min(pos + chunkSize, end), signal, length)
        bytes.set(part.data, pos - begin)
      }
      if (!signal.aborted) this.onDataRange(begin, bytes)
    }
    override abort() {
      controller.abort()
    }
  }
  const range = new DriveTransport(length, data, true)
  job = module.getDocument({
    range,
    rangeChunkSize: chunkSize,
    disableStream: true,
    disableAutoFetch: true,
  })
  return { job, length }
}
