import { readdirSync, readFileSync, writeFileSync, statSync } from 'fs'
import path from 'path'

const directory = '/home/laptop/Downloads/the-captain/public/'
const blogDir = path.join(directory, 'blog')
const outputFile = path.join(directory, 'blog.html')

// Recursively find all HTML files in blogDir
function findHtmlFiles(dir) {
  let results = []
  for (const file of readdirSync(dir)) {
    const fullPath = path.join(dir, file)
    if (statSync(fullPath).isDirectory()) {
      results = results.concat(findHtmlFiles(fullPath))
    } else if (file.endsWith('.html')) {
      results.push(fullPath)
    }
  }
  return results
}

// Helper to get year and month from path (expects blog/YYYY/month/slug.html)
function getYearMonthFromPath(relPath) {
  const parts = relPath.split(path.sep)
  const year = parts.length >= 3 ? parts[1] : 'Unknown'
  // Use the lowercase month name as the key
  const monthStr = parts.length >= 3 ? parts[2].toLowerCase() : 'unknown'
  // Try to get the month number for sorting
  const monthNames = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'
  ]
  const monthNum = monthNames.indexOf(monthStr) + 1 // 1-based, 0 if not found
  return { year, monthStr, monthNum }
}

// Month name lookup (capitalized)
const monthNames = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
]

// Extract top-level heading from HTML file
function extractTitleFromHtml(fullPath) {
  try {
    const content = readFileSync(fullPath, 'utf8')
    const match = content.match(/<h1[^>]*>(.*?)<\/h1>/i)
    if (match) return match[1].trim()
  } catch (e) {}
  // fallback to filename if no heading found
  const name = path.basename(fullPath, '.html')
  return name.replace(/-/g, ' ')
}

const entries = findHtmlFiles(blogDir)
  .map(fullPath => {
    const relPath = path.relative(directory, fullPath)
    const title = extractTitleFromHtml(fullPath)
    const { year, monthStr, monthNum } = getYearMonthFromPath(relPath)
    return { relPath, title, year, monthStr, monthNum }
  })

// Group entries by year and lowercase month name
const grouped = {}
entries.forEach(e => {
  if (!grouped[e.year]) grouped[e.year] = {}
  if (!grouped[e.year][e.monthStr]) grouped[e.year][e.monthStr] = []
  grouped[e.year][e.monthStr].push(e)
})

// Generate grouped HTML in reverse chronological order
let entriesHtml = ''
Object.keys(grouped).sort((a, b) => b.localeCompare(a)).forEach(year => {
  entriesHtml += `<h2>${year}</h2>\n`
  // Separate valid months and others
  const months = Object.keys(grouped[year])
  const validMonths = months
    .map(m => ({
      key: m,
      num: monthNames.map(n => n.toLowerCase()).indexOf(m)
    }))
    .filter(m => m.num >= 0)
    .sort((a, b) => b.num - a.num)
  const otherMonths = months
    .filter(m => monthNames.map(n => n.toLowerCase()).indexOf(m) === -1)
    .sort((a, b) => a.localeCompare(b))

  // Render valid months in reverse order
  validMonths.forEach(({ key, num }) => {
    const monthLabel = monthNames[num]
    entriesHtml += `<h3>${monthLabel}</h3>\n<ul>\n`
    grouped[year][key].slice().reverse().forEach(e => {
      entriesHtml += `<li><a href="${e.relPath.split('.')[0]}">${e.title}</a></li>\n`
    })
    entriesHtml += `</ul>\n`
  })

  // Optionally render other months
  otherMonths.forEach(key => {
    const monthLabel = key.charAt(0).toUpperCase() + key.slice(1)
    entriesHtml += `<h3>${monthLabel}</h3>\n<ul>\n`
    grouped[year][key].slice().reverse().forEach(e => {
      entriesHtml += `<li><a href="${e.relPath}">${e.title}</a></li>\n`
    })
    entriesHtml += `</ul>\n`
  })
})

if (!entriesHtml) entriesHtml = '<p>No blog entries yet.</p>'

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Blog | The Captain's website</title>
  <link rel="stylesheet" href="main.css">
</head>
<body>
  <main>
    <h1>Blog</h1>
    <nav>
      <ul class="no-bullets">
        <li><a class="mute" href="/">Home</a></li>
        <li><a class="mute" href="now">Now</a></li>
        <li><a class="mute" href="about">About</a></li>
        <li><a class="mute" href="follows">Follows</a></li>
        <li class="active">Blog</li>
      </ul>
    </nav>
    <section>
      ${entriesHtml}
    </section>
  </main>
  <footer>
    <a href="http://creativecommons.org/publicdomain/zero/1.0/">No rights reserved</a>.
    Powered by <a href="https://daringfireball.net/projects/markdown/">Markdown</a>.
    Hosted by <a href="https://vercel.com">Vercel</a>.
    DNS by <a href="https://freedns.afraid.org">FreeDNS</a>.
  </footer>
</body>
</html>
`

writeFileSync(outputFile, html)
console.log(`Generated: ${outputFile}`)