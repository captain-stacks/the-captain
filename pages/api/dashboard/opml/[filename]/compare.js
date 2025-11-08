import { readFileSync, readdirSync } from 'fs'
import path from 'path'
import { parseString } from 'xml2js'
import { promisify } from 'util'

const parseStringAsync = promisify(parseString)

const opmlDir = path.join(process.cwd(), 'opml')
const followsDir = path.join(process.cwd(), 'markdown', 'follows')

// Parse OPML file and extract feeds
async function parseOpml(opmlPath) {
  const content = readFileSync(opmlPath, 'utf8')
  const result = await parseStringAsync(content, { explicitArray: false })
  const feeds = []

  function processOutlines(outlines) {
    if (!outlines) return

    if (!Array.isArray(outlines)) outlines = [outlines]

    for (const o of outlines) {
      if (o.$) {
        const html = o.$.htmlUrl || o.$.xmlUrl || ''
        const rss = o.$.xmlUrl || ''
        const title = o.$.text || o.$.title || 'untitled'

        if (rss || html) {
          feeds.push({
            title: title.trim(),
            rss: rss.trim(),
            html: html.trim(),
            key: (rss || html).toLowerCase()
          })
        }
      }

      if (o.outline) {
        processOutlines(o.outline)
      }
    }
  }

  if (result.opml?.body?.outline) {
    processOutlines(result.opml.body.outline)
  }

  // Dedupe by RSS/HTML URL
  const seen = new Map()
  const unique = []
  for (const feed of feeds) {
    if (!seen.has(feed.key)) {
      seen.set(feed.key, true)
      unique.push(feed)
    }
  }

  return unique
}

// Parse follows markdown files
function parseFollows() {
  const files = readdirSync(followsDir).filter(f => f.endsWith('.md'))
  const feeds = []

  for (const file of files) {
    const filePath = path.join(followsDir, file)
    const content = readFileSync(filePath, 'utf8')
    
    // Extract frontmatter
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/)
    if (frontmatterMatch) {
      const frontmatter = frontmatterMatch[1]
      const rssMatch = frontmatter.match(/^rss:\s*(.+)$/m)
      const htmlMatch = frontmatter.match(/^html:\s*(.+)$/m)
      
      const rss = rssMatch ? rssMatch[1].trim() : ''
      const html = htmlMatch ? htmlMatch[1].trim() : ''
      const title = file.replace(/\.md$/, '')
      
      if (rss || html) {
        feeds.push({
          title,
          rss,
          html,
          filename: file,
          key: (rss || html).toLowerCase()
        })
      }
    }
  }

  return feeds
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    try {
      const { filename } = req.query
      if (!filename) {
        return res.status(400).json({ error: 'Filename is required' })
      }

      const filePath = path.join(opmlDir, filename)
      // Security check: ensure file is within opml directory
      if (!filePath.startsWith(opmlDir)) {
        return res.status(403).json({ error: 'Invalid file path' })
      }

      if (!filePath.endsWith('.opml')) {
        return res.status(400).json({ error: 'File must be an OPML file' })
      }

      // Parse OPML feeds
      const opmlFeeds = await parseOpml(filePath)
      
      // Parse follows feeds
      const followsFeeds = parseFollows()

      // Create maps for comparison
      const opmlMap = new Map(opmlFeeds.map(f => [f.key, f]))
      const followsMap = new Map(followsFeeds.map(f => [f.key, f]))

      // Find differences
      const onlyInOpml = opmlFeeds.filter(f => !followsMap.has(f.key))
      const onlyInFollows = followsFeeds.filter(f => !opmlMap.has(f.key))
      
      // Find matches (same URL but possibly different titles)
      const matches = []
      for (const opmlFeed of opmlFeeds) {
        if (followsMap.has(opmlFeed.key)) {
          const followsFeed = followsMap.get(opmlFeed.key)
          matches.push({
            opml: opmlFeed,
            follows: followsFeed,
            titleDiffers: opmlFeed.title.toLowerCase() !== followsFeed.title.toLowerCase()
          })
        }
      }

      res.status(200).json({
        opml: {
          filename,
          count: opmlFeeds.length
        },
        follows: {
          count: followsFeeds.length
        },
        comparison: {
          matches: matches.length,
          onlyInOpml: onlyInOpml.length,
          onlyInFollows: onlyInFollows.length
        },
        onlyInOpml,
        onlyInFollows,
        matches
      })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  } else {
    res.setHeader('Allow', ['GET'])
    res.status(405).json({ error: `Method ${req.method} not allowed` })
  }
}

