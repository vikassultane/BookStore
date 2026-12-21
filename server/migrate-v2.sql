-- Run once against the original BookStore database, before deploying the campus catalog.
ALTER TABLE books ADD COLUMN objectKey TEXT;
ALTER TABLE books ADD COLUMN catalogOnly INTEGER NOT NULL DEFAULT 0;
ALTER TABLE books ADD COLUMN pages INTEGER;
ALTER TABLE books ADD COLUMN price TEXT;
ALTER TABLE books ADD COLUMN priceSource TEXT;
ALTER TABLE books ADD COLUMN priceLabel TEXT;
ALTER TABLE books ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
UPDATE books SET archived = 1 WHERE drive IS NULL AND added <= 100 AND id IN
  ('64317','1342','1661','11','84','2680','215','2701','120','174','345','35');
DELETE FROM categories WHERE name IN ('Romance','Fiction','Horror','Adventure','Science Fiction','Mystery','Fantasy')
  AND NOT EXISTS (SELECT 1 FROM books WHERE books.category=categories.name);
