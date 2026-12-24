import { ArrowUpRight, BookOpen, Download, Inbox, FileText, Clock3 } from 'lucide-react'
import { Cover } from './common'
import type { Catalog, Dashboard } from './model'

export type BookView = 'all' | 'pdf' | 'downloads'
const colors = ['#14634e', '#d3ad5b', '#76ac97', '#5a7f91', '#ac8b72']
const number = (n: number) => n.toLocaleString()
const date = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
})

export function ActivityLog({ items }: { items: Dashboard['activity'] }) {
  return items.length ? (
    items.map(({ entry, time }, i) => (
      <div key={i} className="desk-event">
        <Clock3 />
        <span>{entry}</span>
        <time dateTime={new Date(time).toISOString()}>{date.format(time)}</time>
      </div>
    ))
  ) : (
    <p>No activity yet.</p>
  )
}

export default function Overview({
  catalog,
  session,
  navigate,
}: {
  catalog: Catalog
  session: Dashboard
  navigate: (page: 'Books' | 'Requests' | 'Categories' | 'Activity', view?: BookView) => void
}) {
  const { books } = catalog
  const available = books.filter((b) => !b.catalogOnly)
  const hosted = available.filter((b) => !b.drive)
  const size = hosted.reduce((sum, b) => sum + (b.size || 0), 0)
  const clicks = books.reduce((sum, b) => sum + b.downloads, 0)
  const top = clicks
    ? books.filter((b) => b.downloads > 0).sort((a, b) => b.downloads - a.downloads)
    : [...books].sort((a, b) => b.added - a.added)
  const counts = new Map<string, number>()
  books.forEach((b) => counts.set(b.category, (counts.get(b.category) ?? 0) + 1))
  const subjects = [...counts.entries()].sort((a, b) => b[1] - a[1])
  if (subjects.length > colors.length) {
    const other = subjects.splice(colors.length - 1)
    subjects.push(['Other subjects', other.reduce((n, [, v]) => n + v, 0)])
  }
  let offset = 0
  const metrics = [
    {
      label: 'Catalog entries',
      icon: BookOpen,
      value: books.length,
      detail: counts.size + ' active ' + (counts.size === 1 ? 'subject' : 'subjects'),
      page: 'Books',
    },
    {
      label: 'Available PDFs',
      icon: FileText,
      value: available.length,
      detail: hosted.length + ' uploaded · ' + (available.length - hosted.length) + ' Drive',
      view: 'pdf',
      page: 'Books',
    },
    {
      label: 'Download clicks',
      icon: Download,
      value: clicks,
      detail: 'All time',
      page: 'Books',
      view: 'downloads',
    },
    {
      label: 'New requests',
      icon: Inbox,
      value: session.newCount,
      detail: 'Open inbox',
      page: 'Requests',
    },
  ] as const
  return (
    <>
      <div className="desk-metrics">
        {metrics.map((metric) => {
          const { label, icon: Icon, value, detail, page } = metric
          return (
            <button key={label} onClick={() => navigate(page, 'view' in metric ? metric.view : 'all')}>
              <span>
                <Icon />
                {label}
              </span>
              <strong>{number(value)}</strong>
              <small>
                {detail}
                {page === 'Requests' && <ArrowUpRight />}
              </small>
            </button>
          )
        })}
      </div>
      <div className="desk-panels">
        <section>
          <div className="desk-caption">
            <h2>{clicks ? 'Top download clicks' : 'Latest additions'}</h2>
            <button onClick={() => navigate('Books')}>
              All books <ArrowUpRight />
            </button>
          </div>
          {top.slice(0, 4).map((b, i) => (
            <div className="desk-rank" key={b.id}>
              <span>{i + 1}</span>
              <Cover book={b} />
              <div className="item-title">
                <b>{b.title}</b>
                <small>{b.author}</small>
              </div>
              {clicks > 0 && (
                <span title="Download clicks">
                  <Download />
                  {number(b.downloads)}
                </span>
              )}
            </div>
          ))}
          {!top.length && <p>Use Add book to publish your first title.</p>}
        </section>
        <section>
          <div className="desk-caption">
            <h2>Books by subject</h2>
            <button onClick={() => navigate('Categories')}>
              Manage <ArrowUpRight />
            </button>
          </div>
          {books.length ? (
            <>
              <div className="desk-wheel">
                <svg viewBox="0 0 110 110" aria-hidden="true">
                  {subjects.map(([subject, amount], i) => {
                    const width = (amount / books.length) * 100,
                      start = offset
                    offset += width
                    const run = subjects.length === 1 ? 100 : width - Math.min(0.7, width * 0.15)
                    return (
                      <circle
                        key={i}
                        cx="55"
                        cy="55"
                        r="47"
                        fill="none"
                        pathLength="100"
                        stroke={colors[i]}
                        strokeWidth="12"
                        strokeDasharray={run + ' ' + (100 - run)}
                        strokeDashoffset={-start}
                      >
                        <title>{subject}</title>
                      </circle>
                    )
                  })}
                </svg>
                <div>
                  <strong>{number(books.length)}</strong>
                  <small>{books.length === 1 ? 'Book' : 'Books'}</small>
                </div>
              </div>
              {subjects.map(([name, n], i) => (
                <div className="desk-keyline" key={i}>
                  <i style={{ backgroundColor: colors[i] }} />
                  <span>{name}</span>
                  <b>{n}</b>
                </div>
              ))}
            </>
          ) : (
            <p>Subjects appear here when you add books.</p>
          )}
        </section>
        <section>
          <div className="desk-caption">
            <h2>Recent activity</h2>
            <button onClick={() => navigate('Activity')}>
              View all <ArrowUpRight />
            </button>
          </div>
          <ActivityLog items={session.activity.slice(0, 4)} />
        </section>
        <section className="desk-storage">
          <h2>Direct PDF storage</h2>
          <strong>
            {size >= 1000 ? (size / 1000).toFixed(2) + ' GB' : Number(size.toFixed(2)) + ' MB'}
          </strong>
          <small>
            Used by {hosted.length} uploaded {hosted.length === 1 ? 'PDF' : 'PDFs'}
          </small>
          <p>Google Drive files use separate storage.</p>
        </section>
      </div>
    </>
  )
}
