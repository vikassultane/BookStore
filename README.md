# BookStore

[Visit the campus library](https://studybookstore.pages.dev)

BookStore helps college students and researchers find study materials, read PDFs and save a personal reading list. The website supports subject, author and language filters, text search, grid and list views, and a dark theme. The customer library and the administration console use separate pages and JavaScript entry points. Readers can use the library without an account.

## Request a book

Visitors choose **Request a book**, enter the book name and their name and press **Send request**. Author and cover image are optional. Starting from a search with no matches fills in the title. The browser converts a JPG, PNG or WebP of up to 10 MB into a small WebP preview. The request and thumbnail stay in D1 and require an admin session to view. They never appear in the public catalog.

The **Requests** tab shows a count of new submissions. Search by book, author or requester. Open a cover to enlarge it. Use **New**, **Reviewing**, **Fulfilled** and **Closed** to track progress. The inbox lists 20 requests per page, refreshes while open and has a manual refresh button. Changing status does not publish a book or message the requester.

Each network can make six submissions per ten-minute window. Retrying the same submission from an open form uses the same request ID to avoid duplicates.

## Reading

Swipe left to turn the page, or right to go back. You can also drag with a mouse, press the arrow keys or use the page buttons. Turn partway and return your finger to cancel. A double-tap zooms in around the text under your finger. Drag to pan, then double-tap again to return to 100% and resume page turns.

- **Browse pages** shows nine thumbnails at a time. Choose a group and tap a preview, enter a page number or drag the progress slider to jump.
- **Reading settings** lets you choose White, Sepia or Night and Curl, Slide or Instant. Preferences stay in the browser. System reduced motion always skips the animation. On small screens, this panel also includes save, download and Drive shortcuts.
- **Focus mode** hides the toolbars. Use the small page counter to exit, or press F to toggle it on a keyboard.

The reader keeps up to three full page images at normal zoom. Larger Drive books request the next page on a turn instead of preloading adjacent pages.

**My Library** has Saved, Recent and Bookmarks tabs. **Resume** opens the last unfinished book at the saved page. The Bookmarks tab links directly to marked pages, including books that have not been added to Saved. The reading list and progress stay in the current browser on this device.

Open **Page bookmarks** inside a hosted or Drive PDF to mark the current page and jump back to any marked page later. Book cards show the last page read on this device. BookStore uses the same PDF.js reader for both sources. The site requests Drive PDFs in byte ranges. Books up to 20 MiB load in a few parallel requests. For larger books, PDF.js fetches sections as needed. The file stays in Drive. Reading position, page count and bookmarks are stored in this browser. Replacing the Drive file link starts a separate reading history for that file.

## Publishing

Sign in to the separate administration console with the private library key to manage books and subjects. The server checks the admin session for every management request. Choose **Library** to switch back to the public catalog. On shared devices, use **Sign out** before leaving. Only share documents and artwork you have permission to publish.

- **Upload PDF** accepts one PDF up to 20 MiB. BookStore renders its first page as a cover and counts the pages in the browser. You can supply your own JPEG, PNG or WebP cover. PDF.js runs the online reader.
- **Google Drive** supports larger files and collections. Share each PDF as a viewer with anyone who has the link, allow downloading and test the link in a private window. Paste the file link into the book form. Use **Check PDF** to verify the link and fill in page count and size. Only published file links appear in the library. Folder contents are never automatically published. Google controls availability, traffic limits and download prompts. If Google restricts access, readers can retry or open the original file in Drive.
- **Bulk add** accepts 1–20 Drive links at a time. Paste one row per book using tabs or vertical bars. The final three fields are optional. Without a custom cover, the browser loads the PDF’s first-page thumbnail directly from Google Drive. Only the catalog record and Drive reference are saved for these imports.

```text
Title | Author | Category | Drive file link | Language | Year | Size in MB
```

Prices are optional and require a link to an HTTPS listing. Specify the format of the listed edition. Reading and downloading stay free. A catalog-only entry contains bibliographic details and a cover. It has no PDF.

The overview reports catalog entries, PDF sources, subject distribution, hosted storage, incoming requests and recent activity. Select **Available PDFs** to filter the book list, or **Download clicks** to see books in order of popularity. In **Books**, filter by source or search by title, author, language or subject. The dashboard counts download clicks with a five-second cooldown per title. Clicks do not confirm completed downloads. Removing an uploaded book deletes the hosted PDF. Removing a Drive entry leaves the original Drive file unchanged.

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
npm run test:touch
```

Browser tests run in an isolated in-memory catalog. Set `CHROMIUM_PATH` if Chromium lives outside `/usr/bin/chromium`.

## Cloudflare Pages

1. Connect the repository with production branch `main`, build command `npm run build` and output directory `dist`.
2. Bind a D1 database as `DB` and Workers KV as `FILES`. Use separate data stores for any writable preview environments.
3. For a fresh database, run [server/schema.sql](server/schema.sql). For a database created by the original release, apply [server/migrate-v2.sql](server/migrate-v2.sql) once instead. This archives the original starter records. On any existing database without the request inbox, run [server/migrate-v3.sql](server/migrate-v3.sql) before deploying the updated app. It adds the private requests table and indexes and can be safely repeated.
4. In D1's `settings` table, store the lowercase hexadecimal SHA-256 digest of a randomly generated 32-byte, base64url-encoded admin key under `adminHash`. Keep the plaintext key private. Set `driveFolder` to the owner’s Drive folder URL.
5. Deploy after binding the services. The build bundles [server/worker.ts](server/worker.ts) into `dist/_worker.js`. The previous site forwards visitors to the campus library.

Production uses HTTPS-only, HttpOnly, same-site session cookies with an eight-hour lifetime. The server requires a session for publishing, editing, removal and the dashboard. It checks the origin of write requests and limits login attempts. Cloudflare service limits apply. Check [KV quotas](https://developers.cloudflare.com/kv/platform/limits/) before using direct storage for larger collections.

[Third-party software notices](public/notices.txt)
