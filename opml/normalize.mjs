import path from 'path'
import { readdirSync, readFileSync, writeFileSync } from 'fs'

const base = '/home/laptop/Downloads/the-captain'
const opmlDir = path.join(base, 'opml')
const outDir = opmlDir // write normalized side-by-side

function decodeEntities(s = '') {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
}

// parse attributes from an outline tag (string of the tag)
function parseAttrs(tag) {
  const attrs = {}
  const re = /([a-zA-Z0-9:_-]+)\s*=\s*("(?:[^"]*)"|'(?:[^']*)')/g
  let m
  while ((m = re.exec(tag))) {
    const key = m[1]
    let val = m[2].slice(1, -1)
    val = decodeEntities(val)
    attrs[key] = val
  }
  return attrs
}

function normalizeFile(file) {
  const full = path.join(opmlDir, file)
  const text = readFileSync(full, 'utf8')
  const outlines = []
  // find all <outline ...> tags (self-closing or not)
  const re = /<outline\b([^>]*)\/?>/gi
  let m
  while ((m = re.exec(text))) {
    const tag = m[1]
    const attrs = parseAttrs(tag)
    // pick text/title and xmlUrl (case-insensitive)
    const keys = Object.keys(attrs)
    let title = attrs.text || attrs.title || ''
    // find xmlUrl (case-insensitive)
    const xmlKey = keys.find(k => k.toLowerCase() === 'xmlurl')
    const htmlKey = keys.find(k => k.toLowerCase() === 'htmlurl')
    const url = xmlKey ? attrs[xmlKey] : ''
    const htmlUrl = htmlKey ? attrs[htmlKey] : ''
    // fallback: if text looks like a URL and no xmlUrl, use it
    const maybeUrl = /^https?:\/\//i.test(title) ? title : ''
    const finalUrl = url || maybeUrl || htmlUrl || ''
    // prefer a cleaned title
    title = title.trim()
    outlines.push({ title, url: finalUrl.trim() })
  }

  // dedupe by url if present, otherwise by title
  const seen = new Map()
  outlines.forEach(o => {
    const key = o.url || `title:${o.title}`
    if (!seen.has(key)) seen.set(key, o)
  })

  const normalized = Array.from(seen.values())
    // sort by url then title (case-insensitive)
    .sort((a, b) => {
      const ua = (a.url || '').toLowerCase()
      const ub = (b.url || '').toLowerCase()
      if (ua && ub) {
        if (ua < ub) return -1
        if (ua > ub) return 1
        return 0
      }
      if (ua) return -1
      if (ub) return 1
      const ta = (a.title || '').toLowerCase()
      const tb = (b.title || '').toLowerCase()
      if (ta < tb) return -1
      if (ta > tb) return 1
      return 0
    })

  // write a simple, stable text file for diffing: "url<TAB>title"
  const outName = path.join(outDir, `${path.basename(file)}.normalized.txt`)
  const lines = normalized.map(o => `${o.url}\t${o.title}`)
  writeFileSync(outName, lines.join('\n') + '\n', 'utf8')
  console.log(`Wrote ${outName}`)
}

const files = readdirSync(opmlDir).filter(f => f.endsWith('.opml') || f.endsWith('.xml'))
if (!files.length) {
  console.error('no opml/xml files in', opmlDir)
  process.exit(1)
}
for (const f of files) normalizeFile(f)