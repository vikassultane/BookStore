import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import type { Catalog } from './model'
import { request } from './common'
import './style.css'

const Admin = lazy(() => import('./Admin'))
const leave = () => window.location.replace('/')
const pending = (
  <div className="loading" role="status">
    Opening workspace…
  </div>
)

function Studio() {
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [failed, setFailed] = useState(false)
  const refresh = useCallback(async () => {
    setFailed(false)
    try {
      setCatalog(await request<Catalog>('catalog'))
    } catch {
      setFailed(true)
    }
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])
  return (
    <>
      {failed && (
        <div className="empty" role="alert">
          Couldn’t load the catalog.
          <div className="actions">
            <button className="secondary" onClick={leave}>
              Library
            </button>
            <button className="primary" onClick={refresh}>
              Retry
            </button>
          </div>
        </div>
      )}
      {catalog ? (
        <Suspense fallback={pending}>
          <Admin catalog={catalog} refresh={refresh} onExit={leave} />
        </Suspense>
      ) : (
        !failed && pending
      )}
    </>
  )
}

const root = createRoot(document.getElementById('root')!)
async function openStudio() {
  // The gesture only reveals a sign-in form. All management calls require the
  // server-validated, HttpOnly session, which stays scoped to /api.
  let entry = false
  try {
    const time = Number(sessionStorage.getItem('bookstore:enter'))
    sessionStorage.removeItem('bookstore:enter')
    entry = Date.now() - time >= 0 && Date.now() - time < 30000
  } catch {
    /* Login itself requires cookies. */
  }
  try {
    document.documentElement.classList.toggle('dark', localStorage.getItem('bookstore:dark') === 'true')
  } catch {
    /* use default */
  }
  if (!entry) {
    try {
      await request('admin')
    } catch {
      return leave()
    }
  }
  root.render(<Studio />)
}
window.addEventListener('pagehide', () => {
  document.documentElement.hidden = true
})
window.addEventListener('pageshow', (event) => {
  if (event.persisted) location.reload()
})
void openStudio()
