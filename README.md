# BookStore

[Visit the campus library](https://studybookstore.pages.dev)

BookStore helps college students and researchers find study materials, read PDFs and save a personal reading list. The website supports subject, author and language filters, text search, grid and list views, and a dark theme. Bookmarks, reading history and the last page of each hosted PDF stay in the reader's browser.

## Publishing

Sign in with the private library key to manage books and subjects. Only share documents and artwork you have permission to publish.

- **Upload PDF** accepts one PDF up to 20 MiB. BookStore renders its first page as a cover and counts the pages in the browser. You can supply your own JPEG, PNG or WebP cover. PDF.js runs the online reader.
- **Google Drive** supports larger files and collections. Share each PDF as a viewer with anyone who has the link, allow downloading and test the link in a private window. Paste the file link into the book form. The folder can stay private. Google controls preview availability, traffic limits and download prompts.
- **Bulk add** accepts 1–20 Drive links at a time. Paste one row per book using tabs or vertical bars. The final three fields are optional. You can edit covers afterwards.

```text
Title | Author | Category | Drive file link | Language | Year | Size in MB
```

Prices are optional and require a link to an HTTPS listing. Specify the format of the listed edition. Reading and downloading stay free. A catalog-only entry contains bibliographic details and a cover. It has no PDF.

The dashboard reports direct storage and counts download clicks with a five-second cooldown per title. Removing an uploaded book deletes the hosted PDF. Removing a Drive entry leaves the original Drive file unchanged.

## Development

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

The first run creates a blank SQLite library and a private development key in the ignored `.local` directory. The development server uses the same API handlers as production and keeps file bytes in SQLite. Never commit private keys, database dumps or book files.

```sh
npm test
npm run build
npm run test:browser
```

Browser tests run in an isolated in-memory catalog. Set `CHROMIUM_PATH` if Chromium lives outside `/usr/bin/chromium`.

## Cloudflare Pages

1. Connect the repository with production branch `main`, build command `npm run build` and output directory `dist`.
2. Bind a D1 database as `DB` and Workers KV as `FILES`. Use separate data stores for any writable preview environments.
3. For a fresh database, run [server/schema.sql](server/schema.sql). For a database created by the original release, apply [server/migrate-v2.sql](server/migrate-v2.sql) once instead. This archives the original starter records.
4. In D1's `settings` table, store the lowercase hexadecimal SHA-256 digest of a randomly generated 32-byte, base64url-encoded admin key under `adminHash`. Keep the plaintext key private. Set `driveFolder` to the owner’s Drive folder URL.
5. Deploy after binding the services. The build bundles [server/worker.ts](server/worker.ts) into `dist/_worker.js`. The previous site forwards visitors to the campus library.

Production uses HTTPS-only, HttpOnly, same-site session cookies with an eight-hour lifetime. The server requires a session for publishing, editing, removal and the dashboard. It checks the origin of write requests and limits login attempts. Cloudflare service limits apply. Check [KV quotas](https://developers.cloudflare.com/kv/platform/limits/) before using direct storage for larger collections.

[Third-party software notices](public/notices.txt)
