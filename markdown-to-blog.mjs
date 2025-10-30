#!/usr/bin/env node
import { marked } from 'marked'
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'fs'
import path from 'path'

const directory = '/home/laptop/Downloads/the-captain'
const blogMdDir = path.join(directory, 'markdown', 'blog')
const blogOutDir = path.join(directory, 'public', 'blog')

// Ensure output directory exists
if (!existsSync(blogOutDir)) {
  mkdirSync(blogOutDir, { recursive: true })
}

// Extract title and date from markdown content
function extractMeta(mdContent, filePath) {
  const title = mdContent.match(/^#\s+(.+)$/m)?.[1]?.trim() ||
    path.basename(filePath, '.md').replace(/-/g, ' ')
  
  // Look for a date in the content (could be enhanced with front matter)
  const dateMatch = mdContent.match(/\b(\d{4}[-/]\d{1,2}[-/]\d{1,2})\b/)
  const date = dateMatch ? new Date(dateMatch[1]) : new Date()
  
  return { title, date }
}

// Build full HTML page
function buildHtml(title, content) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${title} | The Captain's website</title>
  <link rel="stylesheet" href="/main.css">
</head>
<body>
  <main>
    <h1>${title}</h1>
    <nav>
      <ul class="no-bullets">
        <li><a class="mute" href="/">Home</a></li>
        <li><a class="mute" href="/now">Now</a></li>
        <li><a class="mute" href="/about">About</a></li>
        <li><a class="mute" href="/follows">Follows</a></li>
        <li><a class="mute" href="/blog">Blog</a></li>
      </ul>
    </nav>
    <section>
      ${content}
    </section>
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

// Get output path based on date and slug
function getOutputPath(slug, date) {
  const year = date.getFullYear().toString()
  const month = date.toLocaleString('en', { month: 'long' }).toLowerCase()
  const yearDir = path.join(blogOutDir, year)
  const monthDir = path.join(yearDir, month)
  
  // Create directories if needed
  mkdirSync(yearDir, { recursive: true })
  mkdirSync(monthDir, { recursive: true })
  
  return path.join(monthDir, `${slug}.html`)
}

// Find all markdown files recursively in the blog directory
function findMarkdownFiles(dir) {
  const files = []
  for (const item of readdirSync(dir)) {
    const fullPath = path.join(dir, item)
    if (existsSync(fullPath)) {
      const stat = statSync(fullPath)
      if (stat.isDirectory()) {
        files.push(...findMarkdownFiles(fullPath))
      } else if (item.endsWith('.md')) {
        files.push(fullPath)
      }
    }
  }
  return files
}

// Main
async function main() {
  const files = findMarkdownFiles(blogMdDir)
  
  for (const mdPath of files) {
    console.log('Processing:', mdPath)
    
    // Read markdown file
    const mdContent = readFileSync(mdPath, 'utf8')
    
    // Extract metadata
    const { title, date } = extractMeta(mdContent, mdPath)
    
    // Convert to HTML (remove title since it's in the template)
    const contentWithoutTitle = mdContent.replace(/^#\s+.*\n/, '')
    const htmlContent = marked(contentWithoutTitle)
    
    // Generate output path
    const slug = path.basename(mdPath, '.md')
    const outPath = getOutputPath(slug, date)
    
    // Write file directly
    writeFileSync(outPath, buildHtml(title, htmlContent))
    
    console.log('Wrote:', outPath)
  }
  
  console.log('Done! Now run generate-blog.mjs to update the blog index.')
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})