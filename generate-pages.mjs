import { marked } from 'marked'
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs'
import path from 'path'

const directory = '/home/laptop/Downloads/the-captain/'
const inputDir = path.join(directory, 'markdown')
const outputDir = directory

// Ensure output directory exists
if (!existsSync(outputDir)) {
  mkdirSync(outputDir)
}

// Define desired page order
const pageOrder = [
  'index',
  'now',
  'about',
  'blog',
]

// Get list of top-level pages (markdown files)
let pages = readdirSync(inputDir)
  .filter(file => file.endsWith('.md') || file.endsWith('.html'))
  .map(file => ({
    name: file.replace('.md', '').replace('.html', ''),
    file
  }))

// Sort pages by pageOrder, others go last alphabetically
pages = [
  ...pageOrder
    .map(name => pages.find(p => p.name === name))
    .filter(Boolean),
  ...pages.filter(p => !pageOrder.includes(p.name)).sort((a, b) =>
    a.name.localeCompare(b.name)
  )
]

// Build menu HTML
function buildMenu(currentPage) {
  return `<nav>
    <ul class="no-bullets">
      ${[...pages, { name: 'blog', file: null }].map(p => {
        const label = p.name === 'index'
          ? 'Home'
          : p.name.charAt(0).toUpperCase() + p.name.slice(1)
        return p.name === currentPage
          ? `<li class="active">${label}</li>`
          : `<li>
              <a class="mute" href="${p.name}">${label}</a>
            </li>`
      }).join('\n')}
    </ul>
  </nav>`
}

// Extract top-level heading (#) from markdown
function extractTitle(mdContent) {
  const match = mdContent.match(/^#\s+(.*)/m)
  return match ? match[1].trim() : 'Untitled'
}

// Basic HTML template
function wrapHtml(title, menu, content) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>The Captain’s website</title>
  <link rel="stylesheet" href="main.css">
</head>
<body>
<main>
  <h1>${title}</h1>
    ${menu}
    ${content}
  </main>
  <footer>
    <a href="http://creativecommons.org/publicdomain/zero/1.0/">No rights reserved</a>.
    Powered by <a href="https://daringfireball.net/projects/markdown/">Markdown</a>.
    Hosted by <a href="https://vercel.com">Vercel</a>.
    DNS by <a href="https://freedns.afraid.org">FreeDNS</a>.
  </footer>
</body>
</html>`
}

// Generate HTML for each markdown file
pages.forEach(({ name, file }) => {
  const mdPath = path.join(inputDir, file)
  let mdContent = readFileSync(mdPath, 'utf8')
  const title = extractTitle(mdContent)
  // Remove the first top-level heading line (e.g. "# Title")
  mdContent = mdContent.replace(/^#\s+.*\n?/, '')
  const htmlContent = marked.parse(mdContent)
  const menu = buildMenu(name)
  const html = wrapHtml(title, menu, htmlContent)
  const outPath = path.join(outputDir, `${name}.html`)
  writeFileSync(outPath, html)
  console.log(`Generated: ${outPath}`)
})