import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync, mkdirSync, existsSync, writeFileSync } from 'node:fs'

// Small SQLite adapter for running the same SQL and request handlers during development.
export function localDB(path = ':memory:', adminKey = '') {
  const db = new DatabaseSync(path)
  db.exec(readFileSync('server/schema.sql', 'utf8'))
  if (!db.prepare("SELECT 1 FROM settings WHERE name='adminHash'").get()) {
    if (!adminKey) throw Error('A development admin key is required.')

    db.prepare('INSERT INTO settings VALUES(?,?), (?,?)').run(
      'adminHash',
      createHash('sha256').update(adminKey).digest('hex'),
      'driveFolder',
      'https://drive.google.com/drive/my-drive',
    )
  }
  db.exec('CREATE TABLE IF NOT EXISTS file_store (key TEXT PRIMARY KEY,data BLOB)')
  const files = {
    async put(key, data) {
      db.prepare('INSERT OR REPLACE INTO file_store VALUES(?,?)').run(key, new Uint8Array(data))
    },
    async get(key) {
      const data = db.prepare('SELECT data FROM file_store WHERE key=?').get(key)?.data
      return data?.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) ?? null
    },
    async delete(key) {
      db.prepare('DELETE FROM file_store WHERE key=?').run(key)
    },
  }
  function prepare(sql, args = []) {
    const stmt = db.prepare(sql)
    return {
      bind(...args) {
        return prepare(sql, args)
      },
      first(column) {
        const row = stmt.get(...args)
        return (column ? row?.[column] : row) ?? null
      },
      all() {
        return { results: stmt.all(...args) }
      },
      run() {
        return stmt.run(...args)
      },
    }
  }
  function batch(stmts) {
    db.exec('BEGIN')
    try {
      const results = stmts.map((s) => s.all())
      db.exec('COMMIT')
      return results
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  return { prepare, batch, files, close: () => db.close() }
}
export function devDB() {
  if (process.env.BOOKSTORE_TEST_KEY) return localDB(':memory:', process.env.BOOKSTORE_TEST_KEY)
  mkdirSync('.local', { recursive: true })
  const keyFile = '.local/admin-key'
  if (!existsSync(keyFile))
    writeFileSync(keyFile, randomBytes(32).toString('base64url'), { mode: 0o600 })
  return localDB('.local/library.db', readFileSync(keyFile, 'utf8').trim())
}
