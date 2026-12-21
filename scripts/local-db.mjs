import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync, mkdirSync, existsSync, writeFileSync } from 'node:fs'
import { seed } from './seed.mjs'

// Small SQLite adapter for running the same SQL and request handlers during development.
export function localDB(path = ':memory:', adminKey = '') {
  const db = new DatabaseSync(path)
  db.exec(readFileSync('server/schema.sql', 'utf8'))
  if (!db.prepare("SELECT 1 FROM settings WHERE name='adminHash'").get()) {
    if (!adminKey) throw Error('A development admin key is required.')
    db.exec(seed)
    db.prepare('INSERT INTO settings VALUES(?,?), (?,?)').run(
      'adminHash',
      createHash('sha256').update(adminKey).digest('hex'),
      'driveFolder',
      'https://drive.google.com/drive/my-drive',
    )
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
  return { prepare, batch, close: () => db.close() }
}
export function devDB() {
  if (process.env.BOOKSTORE_TEST_KEY) return localDB(':memory:', process.env.BOOKSTORE_TEST_KEY)
  mkdirSync('.local', { recursive: true })
  const keyFile = '.local/admin-key'
  if (!existsSync(keyFile))
    writeFileSync(keyFile, randomBytes(32).toString('base64url'), { mode: 0o600 })
  return localDB('.local/library.db', readFileSync(keyFile, 'utf8').trim())
}
