import books from '../classics/books.json' with { type: 'json' }

const quote = (value) => "'" + String(value).replaceAll("'", "''") + "'"
export const seed = books
  .map((b, i) => {
    const list = [b.id, b.title, b.author, b.category, b.description, b.year, b.featured || 0, 100 - i]
    return (
      'INSERT OR IGNORE INTO categories(name) VALUES (' +
      quote(b.category) +
      ');\n' +
      'INSERT OR IGNORE INTO books(id,title,author,category,description,year,featured,added) VALUES (' +
      list.map(quote).join(',') +
      ');'
    )
  })
  .join('\n')
if (process.argv[1]?.endsWith('/seed.mjs')) console.log(seed)
