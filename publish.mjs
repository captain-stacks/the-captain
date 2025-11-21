#!/usr/bin/env node
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { marked } from 'marked'
import RSS from 'rss'
import { parseStringPromise } from 'xml2js'
import { promises as fs } from 'fs'

const { readdir, readFile, writeFile, mkdir, copyFile, stat } = fs

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname)
const MARKDOWN_DIR = path.join(ROOT_DIR, 'markdown')
const BLOG_MARKDOWN_DIR = path.join(MARKDOWN_DIR, 'blog')
const PUBLIC_DIR = path.join(ROOT_DIR, 'public')
const BLOG_PUBLIC_DIR = path.join(PUBLIC_DIR, 'blog')
const SITE_URL = (process.env.SITE_URL || 'https://thecaptain.dev').replace(/\/+$/, '')

const DEFAULT_TASKS = ['pages', 'blog', 'index', 'rss']
const VALID_TASKS = new Set(DEFAULT_TASKS)

const NAV_ITEMS = [
  { slug: 'index', label: 'Home' },
  { slug: 'now', label: 'Now' },
  { slug: 'about', label: 'About' },
  { slug: 'follows', label: 'Follows' },
  { slug: 'blog', label: 'Blog' },
]

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
]
const MONTH_LOOKUP = MONTHS.map(m => m.toLowerCase())

export async function publishSite(options = {}) {
  const tasks = normalizeTasks(options.tasks)
  const verbose = options.verbose !== false

  if (verbose) {
    console.log(`Running publish tasks: ${tasks.join(', ')}`)
  }

  const summary = {
    pages: 0,
    blogPosts: 0,
    blogAssets: 0,
  }

  if (tasks.includes('pages')) {
    summary.pages = await generatePages(verbose)
  }

  if (tasks.includes('blog')) {
    const result = await generateBlogPosts(verbose)
    summary.blogPosts = result.posts
    summary.blogAssets = result.assets
  }

  let blogEntries = []
  if (tasks.includes('index') || tasks.includes('rss')) {
    blogEntries = await collectBlogEntries(verbose)
  }

  if (tasks.includes('index')) {
    await writeBlogIndex(blogEntries, verbose)
  }

  if (tasks.includes('rss')) {
    await writeRssFeed(blogEntries, verbose)
  }

  if (verbose) {
    console.log('Publish summary:')
    console.table(summary)
  }

  return summary
}

async function generatePages(verbose) {
  if (!(await pathExists(MARKDOWN_DIR))) {
    console.warn('Markdown directory missing, skipping static page generation.')
    return 0
  }

  await ensureDir(PUBLIC_DIR)
  const files = await readdir(MARKDOWN_DIR)
  const pageFiles = files.filter(name => name.endsWith('.md'))
  if (!pageFiles.length) {
    return 0
  }

  let count = 0
  for (const file of pageFiles) {
    const slug = path.basename(file, '.md')
    const mdPath = path.join(MARKDOWN_DIR, file)
    const htmlPath = path.join(PUBLIC_DIR, `${slug}.html`)
    const md = await readFile(mdPath, 'utf8')
    const title = extractMarkdownTitle(md)
    const body = stripFirstHeading(md)
    const menu = buildMenu(slug, { absolute: false })
    const htmlContent = marked.parse(body)
    const html = wrapStaticPage(title, menu, htmlContent)
    await writeFile(htmlPath, html, 'utf8')
    count++
    if (verbose) {
      console.log(`• Page ${slug} → ${relativeToRoot(htmlPath)}`)
    }
  }
  return count
}

async function generateBlogPosts(verbose) {
  if (!(await pathExists(BLOG_MARKDOWN_DIR))) {
    console.warn('Blog markdown directory missing, skipping blog post generation.')
    return { posts: 0, assets: 0 }
  }
  let posts = 0
  let assets = 0
  await ensureDir(BLOG_PUBLIC_DIR)

  async function recurse(srcDir, destDir) {
    const entries = await readdir(srcDir, { withFileTypes: true })
    for (const entry of entries) {
      const srcPath = path.join(srcDir, entry.name)
      const destPath = path.join(destDir, entry.name)
      if (entry.isDirectory()) {
        await recurse(srcPath, destPath)
      } else if (entry.name.endsWith('.md')) {
        await ensureDir(path.dirname(destPath))
        const htmlPath = destPath.replace(/\.md$/, '.html')
        await convertMarkdownToBlog(srcPath, htmlPath, verbose)
        posts++
      } else {
        await ensureDir(path.dirname(destPath))
        await copyFile(srcPath, destPath)
        assets++
        if (verbose) {
          console.log(`• Copied asset ${relativeToRoot(destPath)}`)
        }
      }
    }
  }

  await recurse(BLOG_MARKDOWN_DIR, BLOG_PUBLIC_DIR)
  return { posts, assets }
}

async function collectBlogEntries(verbose) {
  if (!(await pathExists(BLOG_PUBLIC_DIR))) {
    console.warn('Blog output directory missing, skipping blog index/RSS.')
    return []
  }

  const files = []
  await gatherHtmlFiles(BLOG_PUBLIC_DIR, files)

  const entries = []
  for (const file of files) {
    const relPath = toPosix(path.relative(PUBLIC_DIR, file))
    const html = await readFile(file, 'utf8')
    const metadata = await stat(file)
    const title = extractHtmlTitle(html) || fallbackTitleFromPath(relPath)
    const sectionHtml = extractSection(html)
    const excerptHtml = extractFirstParagraph(sectionHtml)
    const { year, monthLabel, monthKey, monthIndex } = parseYearMonth(relPath)
    
    // Try to get mtime from source markdown file for more accurate ordering
    const mdPath = file.replace(/\.html$/, '.md').replace(PUBLIC_DIR, MARKDOWN_DIR)
    let mtime = metadata.mtime.getTime()
    try {
      const mdStat = await stat(mdPath)
      mtime = mdStat.mtime.getTime()
    } catch {
      // Fall back to HTML file mtime if markdown doesn't exist
    }
    
    const date = deriveDate(relPath, new Date(mtime))
    entries.push({
      title,
      relPath,
      href: relPath.replace(/\.html$/, ''),
      sectionHtml,
      excerptHtml,
      year,
      monthLabel,
      monthKey,
      monthIndex,
      date,
      mtime,
    })
  }

  const sorted = entries.sort((a, b) => {
    // Primary sort: by date (reverse chronological)
    if (b.date.getTime() !== a.date.getTime()) {
      return b.date.getTime() - a.date.getTime()
    }
    // Secondary sort: by file modification time (newest first)
    return b.mtime - a.mtime
  })

  if (verbose) {
    console.log(`Collected ${sorted.length} blog entries`)
  }

  return sorted
}

async function writeBlogIndex(entries, verbose) {
  const outputPath = path.join(PUBLIC_DIR, 'blog.html')
  const grouped = groupEntries(entries)

  let body = ''
  const years = Array.from(grouped.keys()).sort((a, b) => b.localeCompare(a))
  for (const year of years) {
    body += `<h2>${year}</h2>\n`
    const months = grouped.get(year)
    const monthKeys = Array.from(months.keys()).sort((a, b) => {
      const ma = months.get(a)
      const mb = months.get(b)
      if (ma.monthIndex >= 0 && mb.monthIndex >= 0) {
        return mb.monthIndex - ma.monthIndex
      }
      if (ma.monthIndex >= 0) return -1
      if (mb.monthIndex >= 0) return 1
      return mb.monthLabel.localeCompare(ma.monthLabel)
    })
    for (const key of monthKeys) {
      const bucket = months.get(key)
      body += `<h3>${bucket.monthLabel}</h3>\n<ul>\n`
      bucket.entries.forEach(entry => {
        body += `  <li><a href="${entry.href}">${entry.title}</a></li>\n`
      })
      body += `</ul>\n`
    }
  }

  if (!body) {
    body = '<p>No blog entries yet.</p>'
  }

  const html = wrapBlogIndex(body)
  await writeFile(outputPath, html, 'utf8')
  if (verbose) {
    console.log(`• Updated blog index → ${relativeToRoot(outputPath)}`)
  }
}

async function writeRssFeed(entries, verbose) {
  const outputPath = path.join(PUBLIC_DIR, 'rss.xml')
  
  // Read existing RSS feed to preserve dates for existing entries
  const existingDates = new Map()
  if (await pathExists(outputPath)) {
    try {
      const existingXml = await readFile(outputPath, 'utf8')
      const parsed = await parseStringPromise(existingXml)
      
      if (parsed?.rss?.channel?.[0]?.item) {
        for (const item of parsed.rss.channel[0].item) {
          const guid = item.guid?.[0]?._ || item.guid?.[0] || item.link?.[0]
          const pubDate = item.pubDate?.[0]
          if (guid && pubDate) {
            existingDates.set(guid, new Date(pubDate))
          }
        }
      }
    } catch (err) {
      if (verbose) {
        console.warn(`Could not parse existing RSS feed: ${err.message}`)
      }
    }
  }
  
  const feed = new RSS({
    title: "The Captain's Blog",
    description: 'Personal blog of The Captain',
    feed_url: `${SITE_URL}/rss.xml`,
    site_url: SITE_URL,
    language: 'en',
    pubDate: new Date().toUTCString(),
  })

  const latest = entries.slice(0, 20)
  const now = new Date()
  
  latest.forEach(entry => {
    const url = `${SITE_URL}/${entry.href}`
    // Use existing date if available, otherwise use current time for new entries
    const pubDate = existingDates.get(url) || now
    feed.item({
      title: entry.title,
      description: entry.sectionHtml || entry.excerptHtml || '',
      url,
      guid: url,
      date: pubDate,
    })
  })

  const xml = feed.xml({ indent: true })
  await writeFile(outputPath, xml, 'utf8')
  if (verbose) {
    console.log(`• Updated RSS feed → ${relativeToRoot(outputPath)}`)
  }
}

async function convertMarkdownToBlog(srcPath, destPath, verbose) {
  const md = await readFile(srcPath, 'utf8')
  const title = extractMarkdownTitle(md)
  const body = stripFirstHeading(md)
  const menu = buildMenu('blog', { absolute: true })
  const htmlContent = marked.parse(body)
  const html = wrapBlogPost(title, menu, htmlContent)
  await writeFile(destPath, html, 'utf8')
  if (verbose) {
    console.log(`• Blog post ${relativeToRoot(srcPath)} → ${relativeToRoot(destPath)}`)
  }
}

function buildMenu(activeSlug, { absolute } = { absolute: false }) {
  const items = NAV_ITEMS.map(item => {
    if (item.slug === activeSlug) {
      return `<li class="active">${item.label}</li>`
    }
    const href = item.slug === 'index'
      ? '/'
      : absolute
        ? `/${item.slug}`
        : item.slug
    return `<li><a class="mute" href="${href}">${item.label}</a></li>`
  })
  return `<nav>
    <ul class="no-bullets">
      ${items.join('\n      ')}
    </ul>
  </nav>`
}

function wrapStaticPage(title, menu, content) {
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

function wrapBlogPost(title, menu, content) {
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
    ${menu}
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

function wrapBlogIndex(content) {
  const menu = buildMenu('blog', { absolute: false })
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Blog | The Captain's website</title>
  <link rel="stylesheet" href="main.css">
</head>
<body>
  <main>
    <h1>Blog</h1>
    ${menu}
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

function extractMarkdownTitle(mdContent) {
  const match = mdContent.match(/^#\s+(.+)$/m)
  return match ? match[1].trim() : 'Untitled'
}

function stripFirstHeading(mdContent) {
  return mdContent.replace(/^#\s+.+\n?/, '').trimStart()
}

function extractHtmlTitle(html) {
  const match = html.match(/<h1[^>]*>(.*?)<\/h1>/i)
  return match ? match[1].trim() : null
}

function extractSection(html) {
  const match = html.match(/<section[^>]*>([\s\S]*?)<\/section>/i)
  return match ? match[1].trim() : ''
}

function extractFirstParagraph(sectionHtml) {
  const match = sectionHtml.match(/<p[^>]*>([\s\S]*?)<\/p>/i)
  return match ? match[0] : ''
}

function fallbackTitleFromPath(relPath) {
  const slug = relPath.split('/').pop() || ''
  return slug.replace(/\.html$/, '').replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) || 'Untitled'
}

function parseYearMonth(relPath) {
  const parts = relPath.split('/')
  const year = parts.length >= 2 ? parts[1] : 'Unknown'
  const monthKey = parts.length >= 3 ? parts[2].toLowerCase() : 'unknown'
  const monthIndex = MONTH_LOOKUP.indexOf(monthKey)
  const monthLabel = monthIndex >= 0
    ? MONTHS[monthIndex]
    : capitalize(monthKey)
  return { year, monthKey, monthIndex, monthLabel }
}

function deriveDate(relPath, fallback) {
  const { year, monthIndex } = parseYearMonth(relPath)
  if (/^\d{4}$/.test(year) && monthIndex >= 0) {
    return new Date(Number(year), monthIndex, 1)
  }
  return new Date(fallback)
}

async function gatherHtmlFiles(dir, bucket) {
  if (!(await pathExists(dir))) return
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await gatherHtmlFiles(fullPath, bucket)
    } else if (entry.name.endsWith('.html')) {
      bucket.push(fullPath)
    }
  }
}

function groupEntries(entries) {
  const grouped = new Map()
  entries.forEach(entry => {
    if (!grouped.has(entry.year)) {
      grouped.set(entry.year, new Map())
    }
    const months = grouped.get(entry.year)
    if (!months.has(entry.monthKey)) {
      months.set(entry.monthKey, {
        monthLabel: entry.monthLabel,
        monthIndex: entry.monthIndex,
        entries: [],
      })
    }
    months.get(entry.monthKey).entries.push(entry)
  })
  for (const months of grouped.values()) {
    months.forEach(bucket => {
      bucket.entries.sort((a, b) => {
        // Primary sort: by date (reverse chronological)
        if (b.date.getTime() !== a.date.getTime()) {
          return b.date.getTime() - a.date.getTime()
        }
        // Secondary sort: by file modification time (newest first)
        return b.mtime - a.mtime
      })
    })
  }
  return grouped
}

function normalizeTasks(input) {
  if (!input || !input.length) {
    return DEFAULT_TASKS.slice()
  }
  const tasks = input.filter(task => VALID_TASKS.has(task))
  return tasks.length ? Array.from(new Set(tasks)) : DEFAULT_TASKS.slice()
}

function relativeToRoot(targetPath) {
  return toPosix(path.relative(ROOT_DIR, targetPath))
}

function toPosix(p) {
  return p.replace(/\\/g, '/')
}

async function ensureDir(dir) {
  await mkdir(dir, { recursive: true })
}

async function pathExists(target) {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

function capitalize(value) {
  if (!value) return 'Unknown'
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function parseCliTasks(argv) {
  if (!argv || !argv.length) return null

  if (argv.includes('--blog-only')) {
    return ['blog', 'index', 'rss']
  }

  const singularFlags = argv
    .filter(arg => /^--(pages|blog|index|rss)$/.test(arg))
    .map(arg => arg.slice(2))

  if (singularFlags.length) {
    return singularFlags
  }

  const onlyArg = argv.find(arg => arg.startsWith('--only='))
  if (onlyArg) {
    const entries = onlyArg.split('=')[1]
      .split(',')
      .map(t => t.trim())
      .filter(Boolean)
    const filtered = entries.filter(t => VALID_TASKS.has(t))
    if (filtered.length) return filtered
  }

  const skipArg = argv.find(arg => arg.startsWith('--skip='))
  if (skipArg) {
    const skips = skipArg.split('=')[1]
      .split(',')
      .map(t => t.trim())
      .filter(Boolean)
    return DEFAULT_TASKS.filter(task => !skips.includes(task))
  }

  return null
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const cliTasks = parseCliTasks(process.argv.slice(2))
  publishSite({ tasks: cliTasks || DEFAULT_TASKS })
    .catch(err => {
      console.error(err)
      process.exit(1)
    })
}

