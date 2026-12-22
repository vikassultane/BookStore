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
