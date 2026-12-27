#!/usr/bin/env node
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { marked } from 'marked'
import { parseStringPromise, Builder } from 'xml2js'
import { promises as fs } from 'fs'

const { readdir, readFile, writeFile, mkdir, copyFile, stat, unlink, rmdir } = fs

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname)
const MARKDOWN_DIR = path.join(ROOT_DIR, 'markdown')
const BLOG_MARKDOWN_DIR = path.join(MARKDOWN_DIR, 'blog')
const PUBLIC_DIR = path.join(ROOT_DIR, 'public')
const BLOG_PUBLIC_DIR = path.join(PUBLIC_DIR, 'blog')
const SITE_URL = (process.env.SITE_URL || 'https://thecaptain.dev').replace(/\/+$/, '')

const DEFAULT_TASKS = ['pages', 'blog', 'index', 'feed', 'bookshelf', 'blogroll', 'photos']
const VALID_TASKS = new Set(DEFAULT_TASKS)

const NAV_ITEMS = [
  { slug: 'index', label: 'Home' },
  { slug: 'now', label: 'Now' },
  { slug: 'about', label: 'About' },
  { slug: 'photos', label: 'Photos' },
  { slug: 'bookshelf', label: 'Bookshelf' },
  { slug: 'blogroll', label: 'Blogroll' },
  // { slug: 'follows', label: 'Follows' }, // Temporarily removed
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
    blogPostsRemoved: 0,
    bookshelf: 0,
    blogroll: 0,
    photos: 0,
  }

  if (tasks.includes('pages')) {
    summary.pages = await generatePages(verbose)
  }

  if (tasks.includes('blog')) {
    const result = await generateBlogPosts(verbose)
    summary.blogPosts = result.posts
    summary.blogAssets = result.assets
    summary.blogPostsRemoved = result.removed
  }

  let blogEntries = []
  if (tasks.includes('index') || tasks.includes('feed')) {
    blogEntries = await collectBlogEntries(verbose)
  }

  if (tasks.includes('index')) {
    await writeBlogIndex(blogEntries, verbose)
  }

  if (tasks.includes('feed')) {
    await writeAtomFeed(blogEntries, verbose)
  }

  if (tasks.includes('bookshelf')) {
    summary.bookshelf = await generateBookshelf(verbose)
  }

  if (tasks.includes('blogroll')) {
    summary.blogroll = await generateBlogroll(verbose)
  }

  if (tasks.includes('photos')) {
    summary.photos = await generatePhotosPage(verbose)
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

  // Collect blog entries about "now" page updates if generating now page
  let nowPageUpdates = []
  if (pageFiles.includes('now.md')) {
    nowPageUpdates = await findNowPageUpdates(verbose)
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
    let htmlContent = marked.parse(body)
    
    // Add "Updates" section to now page if there are blog posts about it
    /*
    if (slug === 'now' && nowPageUpdates.length > 0) {
      const updatesSection = buildNowUpdatesSection(nowPageUpdates)
      htmlContent += updatesSection
    }
    */
    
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
  const removed = await pruneBlogPosts(verbose)
  return { posts, assets, removed }
}

// Removes files under public/blog that no longer have a corresponding
// source file under markdown/blog (e.g. a post's .md was deleted), then
// cleans up any directories left empty by that removal. feed.xml is
// generated, not mirrored from markdown, so it's left alone.
async function pruneBlogPosts(verbose) {
  const files = []
  await gatherAllFiles(BLOG_PUBLIC_DIR, files)

  let removed = 0
  for (const filePath of files) {
    const relPath = path.relative(BLOG_PUBLIC_DIR, filePath)
    if (relPath === 'feed.xml') continue

    const srcRelPath = relPath.endsWith('.html')
      ? relPath.replace(/\.html$/, '.md')
      : relPath
    const srcPath = path.join(BLOG_MARKDOWN_DIR, srcRelPath)

    if (!(await pathExists(srcPath))) {
      await unlink(filePath)
      removed++
      if (verbose) {
        console.log(`• Removed stale ${relativeToRoot(filePath)}`)
      }
    }
  }

  if (removed) {
    await removeEmptyDirs(BLOG_PUBLIC_DIR, true)
  }

  return removed
}

async function gatherAllFiles(dir, bucket) {
  if (!(await pathExists(dir))) return
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await gatherAllFiles(fullPath, bucket)
    } else {
      bucket.push(fullPath)
    }
  }
}

async function removeEmptyDirs(dir, isRoot) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.isDirectory()) {
      await removeEmptyDirs(path.join(dir, entry.name), false)
    }
  }
  if (!isRoot) {
    const remaining = await readdir(dir)
    if (remaining.length === 0) {
      await rmdir(dir)
    }
  }
}

async function collectBlogEntries(verbose) {
  if (!(await pathExists(BLOG_PUBLIC_DIR))) {
    console.warn('Blog output directory missing, skipping blog index/feed.')
    return []
  }

  // Read the existing Atom feed to get dates for ordering
  const feedDates = new Map()
  const feedPath = path.join(BLOG_PUBLIC_DIR, 'feed.xml')
  if (await pathExists(feedPath)) {
    try {
      const existingXml = await readFile(feedPath, 'utf8')
      const parsed = await parseStringPromise(existingXml)

      if (parsed?.feed?.entry) {
        for (const item of parsed.feed.entry) {
          const id = item.id?.[0]
          const published = item.published?.[0]
          if (id && published) {
            feedDates.set(id, new Date(published))
          }
        }
      }
    } catch (err) {
      if (verbose) {
        console.warn(`Could not parse existing Atom feed for dates: ${err.message}`)
      }
    }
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
    let hidden = false
    try {
      const mdStat = await stat(mdPath)
      mtime = mdStat.mtime.getTime()
      hidden = isTruthy(parseFrontmatter(await readFile(mdPath, 'utf8')).data.hidden)
    } catch {
      // Fall back to HTML file mtime if markdown doesn't exist
    }
    
    const href = relPath.replace(/\.html$/, '')
    const url = `${SITE_URL}/${href}`
    const date = resolvePostDate({ relPath, mtime, feedDate: feedDates.get(url) })
    
    entries.push({
      title,
      relPath,
      href,
      sectionHtml,
      excerptHtml,
      year,
      monthLabel,
      monthKey,
      monthIndex,
      date,
      mtime,
      hidden,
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

  // Posts with `hidden: true` in their frontmatter are still published at
  // their URL, just not listed here.
  entries = entries.filter(entry => !entry.hidden)

  const rows = entries.map(entry => {
    const dateLabel = formatArchiveDate(entry.date)
    return `      <div class="row">
        <div class="date">${dateLabel}</div>
        <div class="title"><a href="${entry.href}">${entry.title}</a></div>
      </div>`
  }).join('\n')

  const body = entries.length
    ? `<div class="archive">\n${rows}\n</div>`
    : '<p>No blog entries yet.</p>'

  const html = wrapBlogIndex(body)
  await writeFile(outputPath, html, 'utf8')
  if (verbose) {
    console.log(`• Updated blog index → ${relativeToRoot(outputPath)}`)
  }
}

// Atom feed, replacing the RSS feed Bear Blog used to serve at
// blog.thecaptain.dev/feed/ (still advertised on the homepage and in
// follows.html; a redirect chain in next.config.js gets old subscribers
// here). No RSS-style <guid>; Atom's <id> plays that role and, unlike guid,
// is fine matching the visible link.
async function writeAtomFeed(entries, verbose) {
  const outputPath = path.join(BLOG_PUBLIC_DIR, 'feed.xml')

  // Hidden posts (`hidden: true` frontmatter) stay out of the feed too.
  entries = entries.filter(entry => !entry.hidden)

  // Preserve exact published timestamps for entries already in the feed;
  // freshly published entries fall back to "now".
  const existingDates = new Map()
  if (await pathExists(outputPath)) {
    try {
      const existingXml = await readFile(outputPath, 'utf8')
      const parsed = await parseStringPromise(existingXml)

      if (parsed?.feed?.entry) {
        for (const item of parsed.feed.entry) {
          const id = item.id?.[0]
          const published = item.published?.[0]
          if (id && published) {
            existingDates.set(id, new Date(published))
          }
        }
      }
    } catch (err) {
      if (verbose) {
        console.warn(`Could not parse existing Atom feed: ${err.message}`)
      }
    }
  }

  const latest = entries.slice(0, 20)

  const items = latest.map(entry => {
    const url = `${SITE_URL}/${entry.href}`
    const pubDate = resolvePostDate({
      relPath: entry.relPath,
      mtime: entry.mtime,
      feedDate: existingDates.get(url),
    })
    return { entry, url, pubDate }
  })

  // Reverse chronological order (newest first)
  items.sort((a, b) => b.pubDate.getTime() - a.pubDate.getTime())

  const feedUpdated = items.length ? items[0].pubDate : new Date()

  const entriesXml = items.map(({ entry, url, pubDate }) => {
    const contentHtml = entry.sectionHtml || entry.excerptHtml || ''
    const absoluteContentHtml = contentHtml.replace(/src="([^"]*)"/g, (match, src) => {
      if (!src || src.startsWith('http') || src.startsWith('//') || src.startsWith('data:')) {
        return match
      }
      try {
        return `src="${new URL(src, url).href}"`
      } catch {
        return match // if URL parsing fails, better to keep original
      }
    })

    const summaryText = htmlToPlainText(entry.excerptHtml)
    const summaryXml = summaryText
      ? `\n    <summary type="text">${escapeHtml(summaryText)}</summary>`
      : ''

    return `  <entry>
    <id>${escapeHtml(url)}</id>
    <title>${escapeHtml(entry.title)}</title>
    <updated>${pubDate.toISOString()}</updated>
    <author>
      <name>Captain</name>
    </author>${summaryXml}
    <content type="html">${escapeHtml(absoluteContentHtml)}</content>
    <link href="${escapeHtml(url)}" rel="alternate"/>
    <published>${pubDate.toISOString()}</published>
  </entry>`
  }).join('\n')

  const xml = `<?xml version='1.0' encoding='UTF-8'?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>${SITE_URL}/blog</id>
  <title>Captain’s blog</title>
  <updated>${feedUpdated.toISOString()}</updated>
  <author>
    <name>Captain</name>
  </author>
  <link href="${SITE_URL}/blog" rel="alternate"/>
  <link href="${SITE_URL}/blog/feed.xml" rel="self"/>
  <subtitle>Captain’s personal blog</subtitle>
${entriesXml}
</feed>
`

  await ensureDir(BLOG_PUBLIC_DIR)
  await writeFile(outputPath, xml, 'utf8')
  if (verbose) {
    console.log(`• Updated Atom feed → ${relativeToRoot(outputPath)}`)
  }
}

async function convertMarkdownToBlog(srcPath, destPath, verbose) {
  const md = parseFrontmatter(await readFile(srcPath, 'utf8')).body
  const title = extractMarkdownTitle(md)
  const body = stripFirstHeading(md)
  const menu = buildMenu('blog', { absolute: true })

  const renderer = new marked.Renderer()
  renderer.image = function(href, title, text) {
    let realHref = href;
    let realTitle = title;
    let realText = text;

    if (typeof href === 'object' && href !== null) {
      realHref = href.href;
      realTitle = href.title;
      realText = href.text;
    }

    const style = 'width: 100%;';
    const altText = realText || '';
    let out = `<img src="${realHref || ''}" alt="${altText}" style="${style}"`;
    if (realTitle) {
      out += ` title="${realTitle}"`;
    }
    out += '>';
    return out;
  }

  const htmlContent = marked.parse(body, { renderer })
  const html = wrapBlogPost(title, menu, htmlContent)
  await writeFile(destPath, html, 'utf8')
  if (verbose) {
    console.log(`• Blog post ${relativeToRoot(srcPath)} → ${relativeToRoot(destPath)}`)
  }
}

function buildMenu(activeSlug, { absolute } = { absolute: false }) {
  const items = NAV_ITEMS.map(item => {
    const href = item.slug === 'index'
      ? '/'
      : absolute
        ? `/${item.slug}`
        : item.slug
    // Blog link: active on blog index page, but clickable (not active) on blog post pages
    if (item.slug === activeSlug) {
      if (item.slug === 'blog' && absolute) {
        // On a blog post page: blog link is clickable but not active
        return `<li><a class="mute" href="${href}">${item.label}</a></li>`
      }
      // On blog index or other pages: show as active
      return `<li class="active">${item.label}</li>`
    }
    // All other items are clickable links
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
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5">
  <title>Captain's website</title>
  <link rel="stylesheet" href="main.css">
</head>
<body>
<main>
  <h1>${title}</h1>
    ${menu}
    ${content}
  </main>
  <footer>
    <a href="http://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener noreferrer">No rights reserved</a>.
    Source on <a href="https://github.com/captain-stacks/the-captain/" target="_blank" rel="noopener noreferrer">GitHub</a>.
    Hosted by <a href="https://vercel.com" target="_blank" rel="noopener noreferrer">Vercel</a>.
    DNS by <a href="https://freedns.afraid.org" target="_blank" rel="noopener noreferrer">FreeDNS</a>.
  </footer>
</body>
</html>`
}

function wrapBlogPost(title, menu, content) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5">
  <title>Captain's website</title>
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
    <a href="http://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener noreferrer">No rights reserved</a>.
    Source on <a href="https://github.com/captain-stacks/the-captain/" target="_blank" rel="noopener noreferrer">GitHub</a>.
    Hosted by <a href="https://vercel.com" target="_blank" rel="noopener noreferrer">Vercel</a>.
    DNS by <a href="https://freedns.afraid.org" target="_blank" rel="noopener noreferrer">FreeDNS</a>.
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
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5">
  <title>Captain's website</title>
  <link rel="stylesheet" href="main.css">
  <style>
  .archive .row {
    display: grid;
    grid-template-columns: 7.5em 1fr;
    gap: 1em;
  }
  .archive .date {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, 'Roboto Mono', 'Courier New', monospace;
    font-size: 0.9rem;
    white-space: nowrap;
  }
  </style>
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
    <a href="http://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener noreferrer">No rights reserved</a>.
    Source on <a href="https://github.com/captain-stacks/the-captain/" target="_blank" rel="noopener noreferrer">GitHub</a>.
    Hosted by <a href="https://vercel.com" target="_blank" rel="noopener noreferrer">Vercel</a>.
    DNS by <a href="https://freedns.afraid.org" target="_blank" rel="noopener noreferrer">FreeDNS</a>.
  </footer>
</body>
</html>`
}

// Splits optional YAML-style frontmatter (simple `key: value` lines between
// `---` fences at the very top of the file) from the markdown body.
function parseFrontmatter(mdContent) {
  const match = mdContent.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!match) return { data: {}, body: mdContent }
  const data = {}
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^(\w+):\s*(.*)$/)
    if (kv) data[kv[1]] = kv[2].trim()
  }
  return { data, body: mdContent.slice(match[0].length) }
}

function isTruthy(value) {
  return /^(true|yes|1)$/i.test(String(value ?? '').trim())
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
    // UTC, not local time, so this lines up with the UTC-instant dates
    // recovered from the feed regardless of the build machine's timezone.
    return new Date(Date.UTC(Number(year), monthIndex, 1))
  }
  return new Date(fallback)
}

function dateInSameUtcMonth(date, derivedDate) {
  return Boolean(
    date
    && derivedDate
    && date.getUTCFullYear() === derivedDate.getUTCFullYear()
    && date.getUTCMonth() === derivedDate.getUTCMonth()
  )
}

function isMonthSentinel(date, derivedDate) {
  return Boolean(date && derivedDate && date.getTime() === derivedDate.getTime())
}

// Year/month folders are the source of truth for which month a post belongs
// to. A real Atom <published> timestamp refines the day within that month.
// The 1st-of-month midnight UTC value is only a placeholder, so new posts
// (and posts that were stamped with that placeholder) use markdown mtime
// when it falls in the same month.
function resolvePostDate({ relPath, mtime, feedDate }) {
  const derivedDate = deriveDate(relPath, new Date(mtime))
  const fileDate = new Date(mtime)

  if (dateInSameUtcMonth(feedDate, derivedDate) && !isMonthSentinel(feedDate, derivedDate)) {
    return feedDate
  }
  if (dateInSameUtcMonth(fileDate, derivedDate)) {
    return fileDate
  }
  return derivedDate
}

function formatArchiveDate(date) {
  const day = date.getUTCDate().toString().padStart(2, '0')
  const month = MONTHS[date.getUTCMonth()].slice(0, 3)
  return `${day} ${month}, ${date.getUTCFullYear()}`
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

async function gatherMdFiles(dir, bucket) {
  if (!(await pathExists(dir))) return
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await gatherMdFiles(fullPath, bucket)
    } else if (entry.name.endsWith('.md')) {
      bucket.push(fullPath)
    }
  }
}

async function findNowPageUpdates(verbose) {
  if (!(await pathExists(BLOG_MARKDOWN_DIR))) {
    return []
  }

  const mdFiles = []
  await gatherMdFiles(BLOG_MARKDOWN_DIR, mdFiles)

  const updates = []
  for (const mdPath of mdFiles) {
    try {
      const content = await readFile(mdPath, 'utf8')
      // Check if post links to /now or mentions "now page"
      // Match markdown links: [text](/now) or [text](.../now) or [text](.../now#anchor)
      // Match HTML links: href="/now" or href='/now' or href=".../now"
      const hasNowLink = /\[.*?\]\([^)]*\/now[#)]?|href=["'][^"']*\/now/i.test(content)
      const mentionsNowPage = /\bnow\s+page\b/i.test(content)
      
      if (hasNowLink || mentionsNowPage) {
        const relPath = toPosix(path.relative(BLOG_MARKDOWN_DIR, mdPath))
        const { year, monthKey } = parseYearMonth(`blog/${relPath}`)
        const title = extractMarkdownTitle(content) || fallbackTitleFromPath(relPath)
        const date = deriveDate(`blog/${relPath}`, new Date())
        const href = `blog/${relPath.replace(/\.md$/, '')}`
        
        updates.push({
          title,
          href,
          date,
          year,
          monthKey,
        })
      }
    } catch (err) {
      if (verbose) {
        console.warn(`Error reading ${mdPath}: ${err.message}`)
      }
    }
  }

  // Sort by date (newest first)
  updates.sort((a, b) => b.date.getTime() - a.date.getTime())

  return updates
}

function buildNowUpdatesSection(updates) {
  if (updates.length === 0) {
    return ''
  }

  const items = updates.map(update => {
    const dateStr = update.date.toLocaleDateString('en-US', { 
      year: 'numeric', 
      month: 'long', 
      day: 'numeric' 
    })
    return `    <li><a href="/${update.href}">${escapeHtml(update.title)}</a> <span style="color: #888; font-size: 0.9em;">(${dateStr})</span></li>`
  }).join('\n')

  return `
## Updates
Blog posts about changes to this page:

<ul>
${items}
</ul>
`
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

const FOLLOWS_MARKDOWN_DIR = path.join(MARKDOWN_DIR, 'follows')
const BOOKSHELF_RSS = path.join(ROOT_DIR, 'bookshelf.rss')

async function generateBookshelf(verbose) {
  if (!(await pathExists(BOOKSHELF_RSS))) {
    console.warn('Bookshelf RSS missing, skipping bookshelf generation.')
    return 0
  }

  const xml = await readFile(BOOKSHELF_RSS, 'utf8')
  const parsed = await parseStringPromise(xml)
  const items = parsed.rss.channel[0].item.map(item => ({
    title: item.title[0],
    author: item.author_name[0],
    imageUrl: item.book_large_image_url[0],
    link: item.link[0],
    rating: item.user_rating[0],
    readAt: item.user_read_at[0],
    addedAt: item.user_date_added[0],
    bookId: item.book_id[0],
  })).filter(item => item.rating === '5')

  // Sort by readAt date (newest first), with addedAt as fallback
  items.sort((a, b) => {
    const dateA = a.readAt ? new Date(a.readAt) : (a.addedAt ? new Date(a.addedAt) : 0)
    const dateB = b.readAt ? new Date(b.readAt) : (b.addedAt ? new Date(b.addedAt) : 0)
    if (dateB !== dateA) {
      return dateB - dateA
    }
    return 0
  })

  const html = buildBookshelfHtml(items)
  const outputPath = path.join(PUBLIC_DIR, 'bookshelf.html')
  await writeFile(outputPath, html, 'utf8')

  if (verbose) {
    console.log(`• Generated bookshelf page → ${relativeToRoot(outputPath)} (${items.length} items)`)
  }

  return items.length
}

async function generateBlogroll(verbose) {
  if (!(await pathExists(FOLLOWS_MARKDOWN_DIR))) {
    console.warn('Follows markdown directory missing, skipping blogroll generation.')
    return 0
  }

  const files = await readdir(FOLLOWS_MARKDOWN_DIR)
  const mdFiles = files.filter(f => f.endsWith('.md'))
  
  if (!mdFiles.length) {
    return 0
  }

  const items = []
  for (const file of mdFiles) {
    const filePath = path.join(FOLLOWS_MARKDOWN_DIR, file)
    const content = await readFile(filePath, 'utf8')
    const parsed = parseFollowsFrontmatter(content, file)
    if (parsed) {
      items.push(parsed)
    }
  }

  const html = buildBlogrollHtml(items)
  const outputPath = path.join(PUBLIC_DIR, 'blogroll.html')
  await writeFile(outputPath, html, 'utf8')
  
  const sharedItems = items.filter(item => item.share === true && !item.deleted)
  if (verbose) {
    console.log(`• Generated blogroll page → ${relativeToRoot(outputPath)} (${sharedItems.length} items)`)
  }

  // Generate OPML file for blogroll items
  await generateBlogrollOpml(sharedItems, verbose)

  return sharedItems.length
}

function parseFollowsFrontmatter(content, filename) {
  const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/)
  if (!frontmatterMatch) {
    return null
  }

  const frontmatter = frontmatterMatch[1]
  const titleMatch = frontmatter.match(/^title:\s*(.+)$/m)
  const htmlMatch = frontmatter.match(/^html:\s*(.+)$/m)
  const rssMatch = frontmatter.match(/^rss:\s*(.+)$/m)
  const shareMatch = frontmatter.match(/^share:\s*(.+)$/m)
  const deleteMatch = frontmatter.match(/^delete:\s*(.+)$/m)
  // Description is the text content after the frontmatter
  const afterFrontmatter = content.slice(frontmatterMatch[0].length).trim()
  const description = afterFrontmatter || ''

  const html = htmlMatch ? htmlMatch[1].trim() : ''
  const rss = rssMatch ? rssMatch[1].trim() : ''
  const share = shareMatch ? shareMatch[1].trim().toLowerCase() === 'true' : false
  const deleted = deleteMatch ? deleteMatch[1].trim().toLowerCase() === 'true' : false

  // Use title from frontmatter if available, otherwise filename, otherwise hostname
  let title = titleMatch ? titleMatch[1].trim() : path.basename(filename, '.md')
  // Remove quotes from titles (quotes affect alphabetical sorting)
  if (title) {
    title = title.replace(/^["']+|["']+$/g, '')
  }
  try {
    if (!titleMatch && html) {
      const url = new URL(html)
      const hostname = url.hostname.replace(/^www\./, '')
      if (hostname && hostname !== title) {
        // Use hostname as fallback if no title in frontmatter and it's different
        title = hostname
      }
    }
  } catch {
    // Keep current title
  }

  return {
    title,
    html,
    rss,
    share,
    deleted,
    description,
  }
}

async function generateBlogrollOpml(items, verbose) {
  // Filter items that have RSS feeds
  const feeds = items.filter(item => item.rss && item.rss.trim())
  
  if (feeds.length === 0) {
    return
  }

  // Sort feeds alphabetically by title
  feeds.sort((a, b) => {
    const titleA = (a.title || '').toLowerCase().trim()
    const titleB = (b.title || '').toLowerCase().trim()
    if (titleA < titleB) return -1
    if (titleA > titleB) return 1
    return 0
  })

  // Create OPML structure
  const builder = new Builder({ 
    headless: false, 
    xmldec: { version: '1.0', encoding: 'UTF-8' },
    renderOpts: { pretty: true, indent: '  ', newline: '\n' }
  })

  const opmlObject = {
    opml: {
      $: { version: '2.0' },
      head: {
        title: 'Blogroll Recommendations'
      },
      body: {
        outline: feeds.map(feed => ({
          $: {
            text: feed.title || feed.html || feed.rss,
            title: feed.title || feed.html || feed.rss,
            type: 'rss',
            xmlUrl: feed.rss,
            htmlUrl: feed.html || feed.rss
          }
        }))
      }
    }
  }

  const opmlXml = builder.buildObject(opmlObject)

  // Write OPML file
  const opmlPath = path.join(PUBLIC_DIR, 'recommendations.opml')
  await writeFile(opmlPath, opmlXml, 'utf8')

  if (verbose) {
    console.log(`• Generated OPML file → ${relativeToRoot(opmlPath)} (${feeds.length} feeds)`)
  }
}

function buildBlogrollHtml(items) {
  const rows = items
    .filter(item => item.share === true && !item.deleted) // Only include items with share: true, excluding deleted
    .sort((a, b) => {
      const titleA = (a.title || '').toLowerCase().trim()
      const titleB = (b.title || '').toLowerCase().trim()
      if (titleA < titleB) return -1
      if (titleA > titleB) return 1
      return 0
    })
    .map(item => {
      let rssLabel = ''
      try {
        if (item.rss && /^https?:\/\//i.test(item.rss)) {
          rssLabel = item.rss
        } else if (item.html && /^https?:\/\//i.test(item.html)) {
          rssLabel = item.html.replace(/^https?:\/\//, '')
        }
      } catch (err) {
        rssLabel = item.rss || ''
      }

      const desc = item.description ? escapeHtml(item.description) : ' (no description provided) '
      const siteHref = (item.html && /^https?:\/\//i.test(item.html)) 
        ? item.html 
        : (item.rss && /^https?:\/\//i.test(item.rss) ? item.rss : '#')
      const rssHref = (item.rss && /^https?:\/\//i.test(item.rss)) 
        ? item.rss 
        : (item.html && /^https?:\/\//i.test(item.html) ? item.html : '#')
      
      let siteLabel = item.title
      let siteUrlLabel = ''
      try {
        if (item.html && /^https?:\/\//i.test(item.html)) {
          siteUrlLabel = item.html.replace(/^https?:\/\//, '')
        } else if (item.rss && /^https?:\/\//i.test(item.rss)) {
          siteUrlLabel = item.rss.replace(/^https?:\/\//, '')
        }
        if (!siteLabel) {
          siteLabel = siteUrlLabel || item.html || ''
        }
      } catch (err) {
        if (!siteLabel) {
          siteLabel = item.html || ''
        }
      }
      
      // Remove quotes from titles that contain apostrophes
      if (siteLabel && /'/.test(siteLabel)) {
        siteLabel = siteLabel.replace(/^["']+|["']+$/g, '')
      }

      return `        <div class="blog-entry">\n          <div class="row">\n            <div class="site">\n              <a href="${siteHref}" target="_blank" rel="noopener">${escapeHtml(siteLabel)}</a>\n              ${siteUrlLabel ? `<div class="site-url">${escapeHtml(siteUrlLabel)}</div>` : ''}\n            </div>\n            <div class="rss"><a href="${rssHref}" target="_blank" rel="noopener">${escapeHtml(rssLabel)}</a></div>\n          </div>\n          <div class="row desc">${desc}</div>\n        </div>`
    })
    .join('\n\n')

  const menu = buildMenu('blogroll', { absolute: false })
  
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5">
  <title>Captain's website</title>
  <link rel="stylesheet" href="main.css">
  <style>
  /* inline styles for blogroll table */
  .follows-table { 
    width: 100%; 
    margin: 1.5rem 0; 
  }
  .follows-table .blog-entry {
    margin-bottom: 0;
  }
  .follows-table .blog-entry:nth-child(odd) {
    background-color: #e5e5e5;
  }
  .follows-table .blog-entry:nth-child(even) {
    background-color: #f5f5f5;
  }
  .follows-table .row { 
    display: grid; 
    grid-template-columns: 1fr 1fr; 
    gap: 1rem; 
    align-items: center; 
    padding: 0.5rem 0.75rem; 
  }
  .follows-table .row.desc { 
    display: block;
    grid-template-columns: none;
    padding: 0 0.75rem 0.5rem 0.75rem; 
    line-height: 1.5;
    margin-top: -0.25rem;
  }
  .follows-table .site a { 
    font-weight: 600; 
    display: block;
  }
  .follows-table .site a:hover,
  .follows-table .site a:focus {
    color: #2976d3;
  }
  .follows-table .rss { 
    text-align: right;
  }
  .follows-table .rss a { 
    text-decoration: none; 
    color: #000;
  }
  .follows-table .rss a:hover,
  .follows-table .rss a:focus {
    color: #2976d3;
  }
  @media (prefers-color-scheme: dark) {
    .follows-table .blog-entry:nth-child(odd) {
      background-color: #222;
    }
    .follows-table .blog-entry:nth-child(even) {
      background-color: #0e0e0e;
    }
    .follows-table .rss a {
      color: #e1e1e1;
    }
    .follows-table .rss a:hover,
    .follows-table .rss a:focus {
      color: #2976d3;
    }
  }
  @media (prefers-color-scheme: light) {
    .follows-table .blog-entry:nth-child(odd) {
      background-color: #e5e5e5;
    }
    .follows-table .blog-entry:nth-child(even) {
      background-color: #f5f5f5;
    }
    .follows-table .rss a {
      color: #000;
    }
  }
  </style>
</head>
<body>
  <main>
    <h1>Blogroll</h1>
    ${menu}
    <section>
      <p>This is my curated collection of blogs, newsletters, and websites I follow and recommend. These are the voices and perspectives that shape my thinking and keep me informed. If you’d like to subscribe to all of these feeds at once, you can download my <a href="recommendations.opml">recommendations</a> and import them into your feed reader.</p>

      <div class="follows-table">

${rows}

      </div>

    </section>
  </main>
  <footer>
    <a href="http://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener noreferrer">No rights reserved</a>.
    Source on <a href="https://github.com/captain-stacks/the-captain/" target="_blank" rel="noopener noreferrer">GitHub</a>.
    Hosted by <a href="https://vercel.com" target="_blank" rel="noopener noreferrer">Vercel</a>.
    DNS by <a href="https://freedns.afraid.org" target="_blank" rel="noopener noreferrer">FreeDNS</a>.
  </footer>
</body>
</html>`
}

function buildBookshelfHtml(items) {
  const books = items
    .map(item => {
      const bookUrl = `https://www.goodreads.com/book/show/${item.bookId}`
      return `
        <div class="book">
          <a href="${bookUrl}" target="_blank" rel="noopener">
            <img src="${item.imageUrl}" alt="${escapeHtml(item.title)}">
          </a>
          <div class="book-info">
            <h3><a href="${bookUrl}" target="_blank" rel="noopener">${escapeHtml(item.title)}</a></h3>
            <p>by ${escapeHtml(item.author)}</p>
          </div>
        </div>
      `
    })
    .join('\n')

  return wrapBookshelfPage(books)
}

function wrapBookshelfPage(content) {
  const menu = buildMenu('bookshelf', { absolute: false })
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5">
  <title>Captain's website</title>
  <link rel="stylesheet" href="main.css">
  <style>
    .books-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
      gap: 0.5rem;
    }
    .book {
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .book img {
      width: 100%;
      height: auto;
      object-fit: cover;
      margin-bottom: 1rem;
    }
    .book-info {
      text-align: center;
    }
    .book-info h3 {
      margin: 0.5rem 0;
      font-size: 0.9rem;
    }
    .book-info p {
      margin: 0.25rem 0;
      font-size: 0.9rem;
    }
  </style>
</head>
<body>
  <main>
    <h1>Bookshelf</h1>
    ${menu}
    <section>
      <div class="books-grid">
        ${content}
      </div>
    </section>
  </main>
  <footer>
    <a href="http://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener noreferrer">No rights reserved</a>.
    Source on <a href="https://github.com/captain-stacks/the-captain/" target="_blank" rel="noopener noreferrer">GitHub</a>.
    Hosted by <a href="https://vercel.com" target="_blank" rel="noopener noreferrer">Vercel</a>.
    DNS by <a href="https://freedns.afraid.org" target="_blank" rel="noopener noreferrer">FreeDNS</a>.
  </footer>
</body>
</html>`
}

async function generatePhotosPage(verbose) {
  const photosDir = path.join(PUBLIC_DIR, 'photos')
  if (!(await pathExists(photosDir))) {
    console.warn('Photos directory missing, skipping photos page generation.')
    return 0
  }

  const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'])
  const files = []

  async function collectImages(dir) {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        await collectImages(fullPath)
      } else if (imageExtensions.has(path.extname(entry.name).toLowerCase())) {
        files.push(fullPath)
      }
    }
  }

  await collectImages(photosDir)
  files.sort((a, b) => b.localeCompare(a))

  const grouped = new Map()
  for (const filePath of files) {
    const relativePath = path.relative(PUBLIC_DIR, filePath)
    const parts = toPosix(relativePath).split('/')
    const year = parts.length > 2 ? parts[1] : 'Other'
    if (!grouped.has(year)) grouped.set(year, [])

    const href = parts.map((part, index) => index === 0 ? part : encodeURIComponent(part)).join('/')
    const filename = path.basename(filePath, path.extname(filePath))
    grouped.get(year).push({ href, filename })
  }

  const sections = Array.from(grouped.entries())
    .sort(([a], [b]) => b.localeCompare(a, undefined, { numeric: true }))
    .map(([year, photos]) => `
      <section class="photo-year" aria-labelledby="year-${escapeHtml(year)}">
        <h2 id="year-${escapeHtml(year)}">${escapeHtml(year)}</h2>
        <div class="photo-grid">
          ${photos.map(photo => `
          <a class="photo" href="${escapeHtml(photo.href)}" target="_blank" rel="noopener">
            <img src="${escapeHtml(photo.href)}" alt="${escapeHtml(photo.filename)}" loading="lazy">
          </a>`).join('')}
        </div>
      </section>`)
    .join('\n')

  const html = wrapPhotosPage(sections)
  await writeFile(path.join(PUBLIC_DIR, 'photos.html'), html, 'utf8')
  if (verbose) {
    console.log(`• Page photos → ${relativeToRoot(path.join(PUBLIC_DIR, 'photos.html'))} (${files.length} images)`)
  }
  return files.length
}

function wrapPhotosPage(content) {
  const menu = buildMenu('photos', { absolute: false })
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5">
  <title>Captain's website</title>
  <link rel="stylesheet" href="main.css">
  <style>
    .photo-year {
      margin: 2.5rem 0;
    }
    .photo-year h2 {
      margin-bottom: 0.75rem;
    }
    .photo-grid {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .photo {
      display: block;
      width: 100%;
      margin: 0;
      overflow: hidden;
      background: #e5e5e5;
    }
    .photo img {
      display: block;
      width: 100%;
      height: auto;
    }
    @media (min-width: 701px) {
      .photo.is-portrait {
        width: fit-content;
        max-width: 100%;
        margin: 0 auto;
        background: transparent;
      }
      .photo img.is-portrait {
        width: auto;
        max-width: 100%;
        max-height: 95vh;
        margin: 0 auto;
      }
    }
    .photo:hover img,
    .photo:focus img {
      opacity: 0.88;
    }
    .lightbox {
      display: none;
      position: fixed;
      inset: 0;
      z-index: 1000;
      background: rgba(0, 0, 0, 0.96);
      align-items: center;
      justify-content: center;
    }
    .lightbox.open {
      display: flex;
    }
    .lightbox-image {
      width: 100vw;
      height: 100vh;
      max-width: none;
      max-height: none;
      object-fit: contain;
    }
    @media (max-width: 700px), (max-height: 500px) {
      .lightbox-image.is-landscape {
        width: 100vh;
        height: 100vw;
        transform: rotate(90deg);
      }
    }
    .lightbox-button {
      position: absolute;
      z-index: 2;
      border: 0;
      width: 3.25rem;
      height: 3.25rem;
      margin: 0;
      padding: 0;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.92);
      color: #111;
      font-size: 1.75rem;
      line-height: 1;
      text-align: center;
    }
    .lightbox-prev:disabled,
    .lightbox-next:disabled {
      opacity: 0.35;
      cursor: default;
    }
    .lightbox-prev {
      left: 1.25rem;
      top: 50%;
      transform: translateY(-50%);
    }
    .lightbox-next {
      right: 1.25rem;
      top: 50%;
      transform: translateY(-50%);
    }
    .lightbox-close {
      right: 1.25rem;
      top: 1.25rem;
      font-size: 1.5rem;
    }
    @media (max-width: 700px), (max-height: 500px) and (pointer: coarse) {
      .lightbox-prev {
        left: 1.25rem;
        right: auto;
        top: auto;
        bottom: 1.25rem;
        transform: none;
      }
      .lightbox-next {
        left: auto;
        right: 1.25rem;
        top: auto;
        bottom: 1.25rem;
        transform: none;
      }
      .lightbox.is-landscape .lightbox-prev {
        left: 50%;
        right: auto;
        top: 1.25rem;
        bottom: auto;
        transform: translateX(-50%) rotate(90deg);
      }
      .lightbox.is-landscape .lightbox-next {
        left: 50%;
        right: auto;
        top: auto;
        bottom: 1.25rem;
        transform: translateX(-50%) rotate(90deg);
      }
      .lightbox.is-landscape .lightbox-close {
        left: auto;
        right: 1.25rem;
        top: auto;
        bottom: 1.25rem;
      }
    }
  </style>
</head>
<body>
  <main>
    <h1>Photos</h1>
    ${menu}
    <section>
      ${content || '<p>No photos found.</p>'}
    </section>
  </main>
  <footer>
    <a href="http://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener noreferrer">No rights reserved</a>.\nSource on <a href="https://github.com/captain-stacks/the-captain/" target="_blank" rel="noopener noreferrer">GitHub</a>.\nHosted by <a href="https://vercel.com" target="_blank" rel="noopener noreferrer">Vercel</a>.\nDNS by <a href="https://freedns.afraid.org" target="_blank" rel="noopener noreferrer">FreeDNS</a>.
  </footer>
  <div class="lightbox" role="dialog" aria-modal="true" aria-label="Photo viewer" aria-hidden="true">
    <button class="lightbox-button lightbox-close" type="button" aria-label="Close photo viewer">×</button>
    <button class="lightbox-button lightbox-prev" type="button" aria-label="Previous photo">‹</button>
    <img class="lightbox-image" src="" alt="">
    <button class="lightbox-button lightbox-next" type="button" aria-label="Next photo">›</button>
  </div>
  <script>
    (() => {
      const links = Array.from(document.querySelectorAll('.photo'));
      const lightbox = document.querySelector('.lightbox');
      const image = document.querySelector('.lightbox-image');
      const closeButton = document.querySelector('.lightbox-close');
      const prevButton = document.querySelector('.lightbox-prev');
      const nextButton = document.querySelector('.lightbox-next');
      let currentIndex = 0;
      let previousFocus = null;

      links.forEach(link => {
        const thumbnail = link.querySelector('img');
        const markPortrait = () => {
          const isPortrait = thumbnail.naturalHeight > thumbnail.naturalWidth;
          thumbnail.classList.toggle('is-portrait', isPortrait);
          link.classList.toggle('is-portrait', isPortrait);
        };
        thumbnail.addEventListener('load', markPortrait);
        if (thumbnail.complete && thumbnail.naturalWidth > 0) markPortrait();
      });

      function show(index) {
        if (index < 0 || index >= links.length) return;
        currentIndex = index;
        prevButton.disabled = currentIndex === 0;
        nextButton.disabled = currentIndex === links.length - 1;
        const link = links[currentIndex];
        const source = link.querySelector('img');
        image.classList.remove('is-landscape');
        lightbox.classList.remove('is-landscape');
        image.src = link.href;
        image.alt = source.alt;
      }

      image.addEventListener('load', () => {
        const isLandscape = image.naturalWidth > image.naturalHeight;
        image.classList.toggle('is-landscape', isLandscape);
        lightbox.classList.toggle('is-landscape', isLandscape);
      });

      function open(index) {
        previousFocus = document.activeElement;
        show(index);
        lightbox.classList.add('open');
        lightbox.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
        const fullscreenTarget = document.documentElement;
        if (fullscreenTarget.requestFullscreen && !document.fullscreenElement) {
          fullscreenTarget.requestFullscreen().catch(() => {});
        }
        closeButton.focus();
      }

      function close() {
        lightbox.classList.remove('open');
        lightbox.setAttribute('aria-hidden', 'true');
        image.src = '';
        document.body.style.overflow = '';
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
        if (previousFocus) previousFocus.focus();
      }

      links.forEach((link, index) => {
        link.addEventListener('click', event => {
          event.preventDefault();
          open(index);
        });
      });

      closeButton.addEventListener('click', close);
      prevButton.addEventListener('click', () => show(currentIndex - 1));
      nextButton.addEventListener('click', () => show(currentIndex + 1));
      document.addEventListener('keydown', event => {
        if (!lightbox.classList.contains('open')) return;
        if (event.key === 'Escape') close();
        if (event.key === 'ArrowLeft') show(currentIndex - 1);
        if (event.key === 'ArrowRight') show(currentIndex + 1);
      });
      document.addEventListener('fullscreenchange', () => {
        if (!document.fullscreenElement && lightbox.classList.contains('open')) close();
      });
    })();
  </script>
</body>
</html>`
}

function escapeHtml(s) {
  return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function decodeCodePoint(code, fallback) {
  if (!Number.isInteger(code) || code < 0 || code > 0x10FFFF) return fallback
  try {
    return String.fromCodePoint(code)
  } catch {
    return fallback
  }
}

function htmlToPlainText(html) {
  // Only tags that visually separate text become spaces; inline tags such as
  // <em> and <a> are dropped so "<em>word</em>." doesn't become "word .".
  const withoutTags = (html || '')
    .replace(/<\/?(?:p|div|br|hr|li|ul|ol|h[1-6]|blockquote|pre|table|tr|td|th|img|audio|video|figure|figcaption|section)\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '')
  const decoded = withoutTags
    .replace(/&#x([0-9a-f]+);/gi, (match, hex) => decodeCodePoint(Number.parseInt(hex, 16), match))
    .replace(/&#(\d+);/g, (match, dec) => decodeCodePoint(Number.parseInt(dec, 10), match))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
  return decoded.replace(/\s+/g, ' ').trim()
}

function parseCliTasks(argv) {
  if (!argv || !argv.length) return null

  if (argv.includes('--blog-only')) {
    return ['blog', 'index', 'feed']
  }

  const singularFlags = argv
    .filter(arg => /^--(pages|blog|index|feed|photos)$/.test(arg))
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

