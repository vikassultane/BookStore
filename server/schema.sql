PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (
  name TEXT PRIMARY KEY, value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS categories (
  name TEXT PRIMARY KEY COLLATE NOCASE
);
CREATE TABLE IF NOT EXISTS books (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL, author TEXT NOT NULL,
  category TEXT NOT NULL REFERENCES categories(name) ON UPDATE CASCADE,
  description TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'English', year INTEGER,
  drive TEXT UNIQUE, resource TEXT, size REAL,
  featured INTEGER DEFAULT 0 NOT NULL, added INTEGER NOT NULL,
  downloads INTEGER NOT NULL DEFAULT 0, counted INTEGER NOT NULL DEFAULT 0,
  coverVersion TEXT, objectKey TEXT,
  catalogOnly INTEGER NOT NULL DEFAULT 0, pages INTEGER,
  price TEXT, priceSource TEXT, priceLabel TEXT,
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS books_added ON books(added DESC);
CREATE INDEX IF NOT EXISTS books_category ON books(category);
CREATE TABLE IF NOT EXISTS covers (
  id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE, image TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS attempts (
  ip TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS attempts_end ON attempts(until);
CREATE TABLE IF NOT EXISTS activity (
  time INTEGER NOT NULL, entry TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS activity_time ON activity(time DESC);

CREATE TABLE IF NOT EXISTS book_requests (
  id TEXT PRIMARY KEY NOT NULL,
  clientId TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  requester TEXT NOT NULL,
  created INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewing', 'fulfilled', 'closed')),
  cover TEXT
);
CREATE INDEX IF NOT EXISTS book_requests_created ON book_requests(created);
CREATE INDEX IF NOT EXISTS book_requests_status ON book_requests(status, created);
