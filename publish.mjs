#!/usr/bin/env node
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
import { marked } from 'marked'
import RSS from 'rss'
import { parseStringPromise, Builder } from 'xml2js'
import { promises as fs } from 'fs'

const { readdir, readFile, writeFile, mkdir, copyFile, stat } = fs

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname)
const MARKDOWN_DIR = path.join(ROOT_DIR, 'markdown')
const BLOG_MARKDOWN_DIR = path.join(MARKDOWN_DIR, 'blog')
const PUBLIC_DIR = path.join(ROOT_DIR, 'public')
const BLOG_PUBLIC_DIR = path.join(PUBLIC_DIR, 'blog')
const SITE_URL = (process.env.SITE_URL || 'https://thecaptain.dev').replace(/\/+$/, '')

const DEFAULT_TASKS = ['pages', 'blog', 'index', 'rss', 'follows', 'bookshelf', 'blogroll']
const VALID_TASKS = new Set(DEFAULT_TASKS)

const NAV_ITEMS = [
  { slug: 'index', label: 'Home' },
  { slug: 'now', label: 'Now' },
  { slug: 'about', label: 'About' },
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
    follows: 0,
    bookshelf: 0,
    blogroll: 0,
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

  if (tasks.includes('follows')) {
    summary.follows = await generateFollows(verbose)
  }

  if (tasks.includes('bookshelf')) {
    summary.bookshelf = await generateBookshelf(verbose)
  }

  if (tasks.includes('blogroll')) {
    summary.blogroll = await generateBlogroll(verbose)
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
  return { posts, assets }
}

async function collectBlogEntries(verbose) {
  if (!(await pathExists(BLOG_PUBLIC_DIR))) {
    console.warn('Blog output directory missing, skipping blog index/RSS.')
    return []
  }

  // Read existing RSS feed to get dates for ordering
  const rssDates = new Map()
  const rssPath = path.join(PUBLIC_DIR, 'rss.xml')
  if (await pathExists(rssPath)) {
    try {
      const existingXml = await readFile(rssPath, 'utf8')
      const parsed = await parseStringPromise(existingXml)
      
      if (parsed?.rss?.channel?.[0]?.item) {
        for (const item of parsed.rss.channel[0].item) {
          const guid = item.guid?.[0]?._ || item.guid?.[0] || item.link?.[0]
          const pubDate = item.pubDate?.[0]
          if (guid && pubDate) {
            rssDates.set(guid, new Date(pubDate))
          }
        }
      }
    } catch (err) {
      if (verbose) {
        console.warn(`Could not parse existing RSS feed for dates: ${err.message}`)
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
    try {
      const mdStat = await stat(mdPath)
      mtime = mdStat.mtime.getTime()
    } catch {
      // Fall back to HTML file mtime if markdown doesn't exist
    }
    
    // Use RSS date if available, otherwise derive from path/mtime
    const href = relPath.replace(/\.html$/, '')
    const url = `${SITE_URL}/${href}`
    const rssDate = rssDates.get(url)
    const date = rssDate || deriveDate(relPath, new Date(mtime))
    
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
        const items = Array.isArray(parsed.rss.channel[0].item) 
          ? parsed.rss.channel[0].item 
          : [parsed.rss.channel[0].item]
        for (const item of items) {
          // GUID can be stored as text content or in _ property when it has attributes like isPermaLink
          let guid = null
          if (item.guid) {
            const guidValue = Array.isArray(item.guid) ? item.guid[0] : item.guid
            guid = (typeof guidValue === 'object' && guidValue._) ? guidValue._ : guidValue
          }
          if (!guid && item.link) {
            guid = Array.isArray(item.link) ? item.link[0] : item.link
          }
          const pubDate = item.pubDate ? (Array.isArray(item.pubDate) ? item.pubDate[0] : item.pubDate) : null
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
    title: "Captain’s blog",
    description: 'Captain’s personal blog',
    feed_url: `${SITE_URL}/rss.xml`,
    site_url: SITE_URL,
    language: 'en',
    pubDate: new Date().toUTCString(),
  })

  const latest = entries.slice(0, 20)
  const now = new Date()
  
  // Create items with their dates, ensuring reverse chronological order
  const items = latest.map(entry => {
    const url = `${SITE_URL}/${entry.href}`
    // Use existing date if available, otherwise use current time for new entries
    const pubDate = existingDates.get(url) || now
    return {
      entry,
      url,
      pubDate,
    }
  })
  
  // Sort by pubDate in reverse chronological order (newest first)
  items.sort((a, b) => b.pubDate.getTime() - a.pubDate.getTime())
  
  // Add items to feed in reverse chronological order
  items.forEach(({ entry, url, pubDate }) => {
    const contentHtml = entry.sectionHtml || entry.excerptHtml || '';
    const absoluteContentHtml = contentHtml.replace(/src="([^"]*)"/g, (match, src) => {
      if (!src || src.startsWith('http') || src.startsWith('//') || src.startsWith('data:')) {
        return match;
      }
      try {
        const imageUrl = new URL(src, url).href;
        return `src="${imageUrl}"`;
      } catch (e) {
        return match; // if URL parsing fails, better to keep original
      }
    });

    feed.item({
      title: entry.title,
      description: absoluteContentHtml,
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
      : item.slug === 'blog'
        ? 'https://blog.thecaptain.dev'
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
    Powered by <a href="https://daringfireball.net/projects/markdown/" target="_blank" rel="noopener noreferrer">Markdown</a>.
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
    Powered by <a href="https://daringfireball.net/projects/markdown/" target="_blank" rel="noopener noreferrer">Markdown</a>.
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
</head>
<body>
  <main>
    <h1>Blog</h1>
    ${menu}
    <section>
      <p>This blog has moved to <a href="https://blog.thecaptain.dev">https://blog.thecaptain.dev</a>.</p>
    </section>
  </main>
  <footer>
    <a href="http://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener noreferrer">No rights reserved</a>.
    Powered by <a href="https://daringfireball.net/projects/markdown/" target="_blank" rel="noopener noreferrer">Markdown</a>.
    Hosted by <a href="https://vercel.com" target="_blank" rel="noopener noreferrer">Vercel</a>.
    DNS by <a href="https://freedns.afraid.org" target="_blank" rel="noopener noreferrer">FreeDNS</a>.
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

async function generateFollows(verbose) {
  if (!(await pathExists(FOLLOWS_MARKDOWN_DIR))) {
    console.warn('Follows markdown directory missing, skipping follows generation.')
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

  // Sort alphabetically by title
  items.sort((a, b) => {
    const titleA = (a.title || '').toLowerCase()
    const titleB = (b.title || '').toLowerCase()
    return titleA.localeCompare(titleB)
  })

  const html = buildFollowsHtml(items)
  const outputPath = path.join(PUBLIC_DIR, 'follows.html')
  await writeFile(outputPath, html, 'utf8')
  
  if (verbose) {
    console.log(`• Generated follows page → ${relativeToRoot(outputPath)} (${items.length} items)`)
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
  
  const sharedItems = items.filter(item => item.share === true)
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
  // Description is the text content after the frontmatter
  const afterFrontmatter = content.slice(frontmatterMatch[0].length).trim()
  const description = afterFrontmatter || ''

  const html = htmlMatch ? htmlMatch[1].trim() : ''
  const rss = rssMatch ? rssMatch[1].trim() : ''
  const share = shareMatch ? shareMatch[1].trim().toLowerCase() === 'true' : false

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
    description,
  }
}

function buildFollowsHtml(items) {
  const rows = items
    .filter(item => item.share !== false) // Only include items with share: true or undefined
    .map(item => {
      let rssLabel = ''
      try {
        if (item.rss && /^https?:\/\//i.test(item.rss)) {
          rssLabel = item.rss
        } else if (item.html && /^https?:\/\//i.test(item.html)) {
          rssLabel = new URL(item.html).pathname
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

      return `        <div class="row">\n          <div class="site"><a href="${siteHref}" target="_blank" rel="noopener">${escapeHtml(item.title || item.html)}</a></div>\n          <div class="rss"><a href="${rssHref}" target="_blank" rel="noopener">${escapeHtml(rssLabel)}</a></div>\n        </div>\n        <div class="row desc">${desc}</div>`
    })
    .join('\n\n')

  const menu = buildMenu('follows', { absolute: false })
  
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5">
  <title>Captain's website</title>
  <link rel="stylesheet" href="main.css">
  <style>
  /* inline styles for follows table */
  .follows-table { 
    width: 100%; 
    margin: 2rem 0; 
  }
  .follows-table .row { 
    display: grid; 
    grid-template-columns: 1fr 1fr; 
    gap: 1rem; 
    align-items: start; 
    padding: 1rem 0.5rem; 
    border-bottom: 1px solid rgba(225, 225, 225, 0.2); 
  }
  .follows-table .row:last-child {
    border-bottom: none;
  }
  .follows-table .desc { 
    grid-column: 1 / -1; 
    padding: 0.75rem 0.5rem 1rem 0.5rem; 
    color: #e1e1e1; 
    font-size: 0.9rem; 
    line-height: 1.6;
    opacity: 0.9;
  }
  .follows-table .site a { 
    font-weight: 600; 
    color: #e1e1e1; 
    text-decoration: none; 
  }
  .follows-table .site a:hover,
  .follows-table .site a:focus {
    color: #2976d3;
  }
  .follows-table .rss a { 
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, 'Roboto Mono', 'Courier New', monospace; 
    color: #e1e1e1; 
    text-decoration: none; 
    font-size: 0.85rem;
    opacity: 0.8;
  }
  .follows-table .rss a:hover,
  .follows-table .rss a:focus {
    color: #2976d3;
    opacity: 1;
  }
  .muted { 
    color: #e1e1e1; 
  }
  </style>
</head>
<body>
  <main>
    <h1>Follows</h1>
    ${menu}
    <section>
      <p>Feeds I follow (RSS / Atom). Site link on the left, feed link on the right. Every other row is a description spanning both columns.</p>

      <div class="follows-table">

${rows}

      </div>

    </section>
  </main>
  <footer>
    <a href="http://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener noreferrer">No rights reserved</a>.
    Powered by <a href="https://daringfireball.net/projects/markdown/" target="_blank" rel="noopener noreferrer">Markdown</a>.
    Hosted by <a href="https://vercel.com" target="_blank" rel="noopener noreferrer">Vercel</a>.
    DNS by <a href="https://freedns.afraid.org" target="_blank" rel="noopener noreferrer">FreeDNS</a>.
  </footer>
</body>
</html>`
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
    .filter(item => item.share === true) // Only include items with share: true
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
          rssLabel = item.rss.replace(/\/$/, '')
        } else if (item.html && /^https?:\/\//i.test(item.html)) {
          const url = new URL(item.html)
          rssLabel = url.hostname + url.pathname.replace(/\/$/, '')
        }
      } catch (err) {
        rssLabel = item.rss ? item.rss.replace(/\/$/, '') : ''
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
          const url = new URL(item.html)
          siteUrlLabel = url.hostname + url.pathname.replace(/\/$/, '')
        } else if (item.rss && /^https?:\/\//i.test(item.rss)) {
          const url = new URL(item.rss)
          siteUrlLabel = url.hostname + url.pathname.replace(/\/$/, '')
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
    Powered by <a href="https://daringfireball.net/projects/markdown/" target="_blank" rel="noopener noreferrer">Markdown</a>.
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
    Powered by <a href="https://daringfireball.net/projects/markdown/" target="_blank" rel="noopener noreferrer">Markdown</a>.
    Hosted by <a href="https://vercel.com" target="_blank" rel="noopener noreferrer">Vercel</a>.
    DNS by <a href="https://freedns.afraid.org" target="_blank" rel="noopener noreferrer">FreeDNS</a>.
  </footer>
</body>
</html>`
}

function escapeHtml(s) {
  return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function parseCliTasks(argv) {
  if (!argv || !argv.length) return null

  if (argv.includes('--blog-only')) {
    return ['blog', 'index', 'rss']
  }

  const singularFlags = argv
    .filter(arg => /^--(pages|blog|index|rss|follows)$/.test(arg))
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

