// Only a stored catalog reference or an authenticated admin preview can call this.
// The browser requests bounded byte ranges, never a caller-selected remote URL.
type Source = { drive: string; resource: string | null }

export async function driveRange(req: Request, source: Source) {
  const failure = (status: number) =>
    Response.json(
      { error: 'Drive could not provide this PDF range.' },
      { status, headers: { 'Cache-Control': 'no-store' } },
    )
  const range = req.headers.get('range') || ''
  const parts = /^bytes=(\d+)-(\d+)$/.exec(range)
  if (!parts) return failure(416)
  const start = Number(parts[1]),
    end = Number(parts[2])
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    end < start ||
    end - start >= 2 * 1024 * 1024
  )
    return failure(416)

  const url = new URL('https://drive.usercontent.google.com/download')
  url.searchParams.set('id', source.drive)
  url.searchParams.set('export', 'download')
  url.searchParams.set('confirm', 't')
  if (source.resource) url.searchParams.set('resourcekey', source.resource)
  let upstream: Response
  try {
    upstream = await fetch(url, {
      headers: { Range: range, 'Accept-Encoding': 'identity' },
      redirect: 'manual',
      credentials: 'omit',
    })
  } catch {
    return failure(502)
  }
  const reject = (status: number) => {
    void upstream.body?.cancel().catch(() => {})
    return failure(status)
  }
  if (upstream.status === 416 || upstream.status === 429) return reject(upstream.status)
  const type = upstream.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (!upstream.body || (type !== 'application/pdf' && type !== 'application/octet-stream'))
    return reject(502)
  const returned = upstream.headers.get('content-range') || ''
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(returned)
  const size = Number(upstream.headers.get('content-length'))
  const headers = new Headers({
    'Content-Type': 'application/pdf',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'none'",
  })
  if (upstream.status === 206 && match) {
    const total = Number(match[3]),
      last = Number(match[2])
    if (
      !Number.isSafeInteger(total) ||
      total <= start ||
      Number(match[1]) !== start ||
      last !== Math.min(end, total - 1) ||
      (size && size !== last - start + 1)
    )
      return reject(502)
    headers.set('Content-Range', returned)
  } else if (upstream.status !== 200 || start !== 0 || size < 1 || size > end + 1) return reject(502)
  if (size) headers.set('Content-Length', String(size))
  return new Response(upstream.body, { status: upstream.status, headers })
}
