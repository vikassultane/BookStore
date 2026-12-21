# BookStore

[Open the library](https://bookstore-vikas.pages.dev) · [Admin sign-in](https://bookstore-vikas.pages.dev/admin)

BookStore is a responsive digital library with an illustrated featured shelf, book and author search, category browsing, language filters, sorting, grid and list views, and a dark theme. Readers can save books and revisit recently opened titles on the same browser. The 12 starter editions open in a PDF.js reader that saves the current page. Books published from Google Drive use Google's embedded reader and download flow.

## Apni PDF kaise publish karein

1. Admin sign-in par private key paste karein. Key ko password manager mein save karein.
2. **Drive folder** par click karke PDF upload karein. Sirf us file ka **Share → General access → Anyone with the link → Viewer** select karein. Folder private rakhein.
3. **Copy link** karein. Private browser window mein link check karein. PDF bina sign-in ke khulni chahiye. Download bhi enabled hona chahiye.
4. Admin panel mein **Add book** kholein. Drive link, title, author aur category daalein. Language, year, description, file size aur cover bhi set kar sakte hain. Cover ke liye 2:3 portrait JPG, PNG ya WebP achha rahega.
5. Sharing aur distribution rights confirm karke **Publish book** par click karein. Readers ko latest catalog page refresh karne par dikhega.

**Bulk add** accepts up to 20 lines at once. Paste tab-separated spreadsheet rows or use vertical bars, without a header.

```text
Title | Author | Category | Drive file link | Language | Year | Size in MB
```

The last three columns are optional. You can edit each entry to add a description, cover or featured placement. Duplicate Drive IDs are rejected and a failed batch saves no books. The category field also accepts new names. Rename categories in the Categories tab, or remove them after reassigning all books.

## Storage and privacy

- **Google Drive** holds your PDFs. A published file link is public to visitors. Only publish works you may distribute. The app does not list private folders or change Drive permissions. Removing a catalog entry leaves the original file intact. Change sharing in Drive to withdraw public access.
- **Cloudflare D1** stores the catalog, resized covers, login records, recent admin activity and download click counts. The Drive storage card totals the sizes entered by the admin. Check actual remaining quota in Google Drive, including storage shared with Gmail and Photos. Google may restrict previews or downloads during high traffic.
- **Cloudflare Pages** serves the site and starter editions. The Pages Function handles only `/api/*`. A click count records requests through the site's download buttons, coalescing repeat clicks within five seconds per title. It cannot confirm that a transfer completed.
- **On the reader's device**, local storage holds saved books, recent reads, starter page numbers and viewing preferences. Clearing site data resets them.
- **Admin access** uses a randomly generated 256-bit key. D1 stores its digest. Successful sign-ins establish an eight-hour HttpOnly session with Secure on HTTPS and SameSite Strict. The API checks write origins and limits failed login attempts. The production key and folder link are kept out of the repository.

## Development

Use Node 24 and npm.

```sh
npm ci
npm run dev
```

On first run the build typesets the starter editions into the ignored `public/books/` directory. Local development uses Node's SQLite database in `.local/library.db`. The first launch writes a separate development key to `.local/admin-key`. Development never connects to the production D1 database.

```sh
npm run check
npm test
npm run build
npm run test:browser
```

The browser test starts an isolated preview with an in-memory database. Set `CHROMIUM_PATH` to a local Chromium executable if it is not at `/usr/bin/chromium`. To regenerate PDFs after editing a source, run `npm run books -- --force`.

## Deployment and maintenance

Cloudflare Pages builds the production branch `main` using `npm run build` and publishes `dist`. The project requires a D1 binding named `DB` in production. The production database is already initialized. Publishing books does not require a code deployment.

For a fresh instance, create an empty D1 database, execute [server/schema.sql](server/schema.sql), and optionally apply the SQL printed by `node scripts/seed.mjs`. Set the two rows in `settings` using a trusted administrator connection. Keep these values outside the repository.

| Name | Value |
| --- | --- |
| `driveFolder` | Private Google Drive folder URL shown after admin sign-in |
| `adminHash` | Lowercase SHA-256 hex digest of a new random 32-byte key encoded as base64url text, without a trailing newline |

For key rotation, generate a fresh high-entropy key in a trusted environment, update the digest and clear `sessions` to revoke existing sign-ins. Store the raw key in a private password manager. Do not include any admin key in a commit, issue or client-side environment variable.

## Starter editions

The [catalog](classics/books.json) pairs the following US public-domain texts with original AI-generated jackets. The compressed sources contain reading text adapted for this edition. The build normalizes spacing, omits illustrations and typesets PDFs with embedded fonts. Availability of works outside the US depends on local copyright law.

| Title | Source edition |
| --- | --- |
| The Great Gatsby | [64317](https://www.gutenberg.org/ebooks/64317) |
| Pride and Prejudice | [1342](https://www.gutenberg.org/ebooks/1342) |
| The Adventures of Sherlock Holmes | [1661](https://www.gutenberg.org/ebooks/1661) |
| Alice’s Adventures in Wonderland | [11](https://www.gutenberg.org/ebooks/11) |
| Frankenstein | [84](https://www.gutenberg.org/ebooks/84) |
| Meditations | [2680](https://www.gutenberg.org/ebooks/2680) |
| The Call of the Wild | [215](https://www.gutenberg.org/ebooks/215) |
| Moby-Dick | [2701](https://www.gutenberg.org/ebooks/2701) |
| Treasure Island | [120](https://www.gutenberg.org/ebooks/120) |
| The Picture of Dorian Gray | [174](https://www.gutenberg.org/ebooks/174) |
| Dracula | [345](https://www.gutenberg.org/ebooks/345) |
| The Time Machine | [35](https://www.gutenberg.org/ebooks/35) |

The book text sources come from Project Gutenberg. This site is independently published. See [third-party notices](public/notices.txt) for fonts and libraries.
