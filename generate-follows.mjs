#!/usr/bin/env node
import fs from 'fs'
import path from 'path'
import http from 'http'
import https from 'https'

const args = process.argv.slice(2)
const OPENAI_KEY = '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'
const OPENAI_BASE = process.env.OPENAI_API_BASE || 'https://api.openai.com/v1'
const useAi = args.includes('--ai')
const useLocalAi = args.includes('--local-ai')
// optional limit: --limit=5
const limitArg = args.find(a => a.startsWith('--limit='))
const limit = limitArg ? parseInt(limitArg.split('=')[1], 10) : null

const base = '/home/laptop/Downloads/the-captain'
const opmlDir = path.join(base, 'opml')
const outFile = path.join(base, 'follows.html')

const doDescribe = args.includes('--describe')

function decodeEntities(s = '') {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
}

function parseAttrs(tag) {
  const attrs = {}
  const re = /([a-zA-Z0-9:_-]+)\s*=\s*("[^"]*"|'[^']*')/g
  let m
  while ((m = re.exec(tag))) {
    const key = m[1]
    let val = m[2].slice(1, -1)
    val = decodeEntities(val)
    attrs[key] = val
  }
  return attrs
}

function collectOutlinesFromText(text) {
  const outlines = []
  const re = /<outline\b([^>]*)\/?>/gi
  let m
  while ((m = re.exec(text))) {
    const tag = m[1]
    const attrs = parseAttrs(tag)
    const keys = Object.keys(attrs)
    let title = attrs.text || attrs.title || ''
    const xmlKey = keys.find(k => k.toLowerCase() === 'xmlurl')
    const htmlKey = keys.find(k => k.toLowerCase() === 'htmlurl')
    const url = xmlKey ? attrs[xmlKey] : ''
    const htmlUrl = htmlKey ? attrs[htmlKey] : ''
    const maybeUrl = /^https?:\/\//i.test(title) ? title : ''
    const finalUrl = (url || maybeUrl || htmlUrl || '').trim()
    title = title.trim()
    if (finalUrl || title) outlines.push({ title, url: finalUrl })
  }
  return outlines
}

function readOpmlFiles(dir) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter(f => f.endsWith('.opml') || f.endsWith('.xml'))
}

function buildFollowsHtml(items) {
  const rows = items.map(i => {
    let rssLabel = ''
    try {
      rssLabel = i.rssText || i.rss || (i.url && (/^https?:\/\//i.test(i.url) ? new URL(i.url).pathname : ''))
    } catch (err) {
      rssLabel = i.rssText || i.rss || ''
    }
    const desc = i.description ? escapeHtml(i.description) : ' (no description provided) '
    const siteHref = (i.url && /^https?:\/\//i.test(i.url)) ? i.url : (i.rss && /^https?:\/\//i.test(i.rss) ? i.rss : '#')
    const rssHref = (i.rss && /^https?:\/\//i.test(i.rss)) ? i.rss : (i.url && /^https?:\/\//i.test(i.url) ? i.url : '#')
    return `        <div class="row">\n          <div class="site"><a href="${siteHref}" target="_blank" rel="noopener">${escapeHtml(i.title || i.url)}</a></div>\n          <div class="rss"><a href="${rssHref}" target="_blank" rel="noopener">${escapeHtml(rssLabel)}</a></div>\n        </div>\n        <div class="row desc muted">${desc}</div>`
  }).join('\n\n')
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5">
  <title>Follows | The Captain's website</title>
  <link rel="stylesheet" href="main.css">
  <style>
  /* inline styles to ensure table looks correct even if main.css changes */
  .follows-table { width: 100%; margin: 1rem 0; }
  .follows-table .row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; align-items: start; padding: 0.6rem 0.25rem; border-bottom: 1px solid var(--muted-border, #e6e6e6); }
  .follows-table .desc { grid-column: 1 / -1; padding: 0.6rem 0.75rem; color: var(--muted, #555); font-size: 0.95rem; }
  .follows-table .site a { font-weight: 600; color: inherit; text-decoration: none; }
  .follows-table .rss a { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, 'Roboto Mono', 'Courier New', monospace; color: var(--muted, #444); text-decoration: none; }
  .muted { color: var(--muted, #666); }
  </style>
</head>
<body>
  <main>
    <h1>Follows</h1>
    <nav>
      <ul class="no-bullets">
        <li><a class="mute" href="/">Home</a></li>
        <li><a class="mute" href="now">Now</a></li>
        <li><a class="mute" href="about">About</a></li>
        <li><a class="mute" href="blog">Blog</a></li>
      </ul>
    </nav>
    <section>
      <p>Feeds I follow (RSS / Atom). Site link on the left, feed link on the right. Every other row is a description spanning both columns.</p>

      <div class="follows-table">

${rows}

      </div>

    </section>
  </main>
  <footer>
    <a href="http://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener noreferrer">No rights reserved</a>.
  </footer>
</body>
</html>`
}

function escapeHtml(s) {
  return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function fetchUrl(url, timeout = 8000, redirects = 5) {
  return new Promise((resolve) => {
    try {
      const parsed = new URL(url)
      const lib = parsed.protocol === 'https:' ? https : http
      const options = { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; generate-follows/1.0)' }, timeout }
      const req = lib.get(url, options, res => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
          const loc = new URL(res.headers.location, url).toString()
          res.resume()
          resolve(fetchUrl(loc, timeout, redirects - 1))
          return
        }
        if (res.statusCode && res.statusCode >= 400) {
          res.resume()
          resolve({ ok: false, status: res.statusCode, body: '' })
          return
        }
        let data = ''
        res.setEncoding('utf8')
        res.on('data', chunk => data += chunk)
        res.on('end', () => resolve({ ok: true, status: res.statusCode || 200, body: data }))
      })
      req.on('error', err => resolve({ ok: false, status: 0, error: err.message, body: '' }))
      req.on('timeout', () => { req.destroy(); resolve({ ok: false, status: 0, error: 'timeout', body: '' }) })
    } catch (err) {
      resolve({ ok: false, status: 0, error: err.message, body: '' })
    }
  })
}

function extractSummary(html, siteName) {
  if (!html) return null
  let m = html.match(/<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i)
  if (!m) m = html.match(/<meta\s+content=["']([^"']+)["']\s+name=["']description["']/i)
  if (!m) m = html.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']+)["']/i)
  if (m && m[1]) return decodeEntities(m[1].replace(/\s+/g, ' ').trim())
  m = html.match(/<meta\s+name=["']twitter:description["']\s+content=["']([^"']+)["']/i)
  if (m && m[1]) return decodeEntities(m[1].replace(/\s+/g, ' ').trim())
  m = html.match(/<title>([^<]+)<\/title>/i)
  if (m && m[1]) return decodeEntities(m[1].trim())
  m = html.match(/<p[^>]*>([\s\S]*?)<\/p>/i)
  if (m && m[1]) return decodeEntities(m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
  return siteName ? `${siteName}` : null
}

function extractPlaintext(html) {
  if (!html) return ''
  // remove scripts and styles
  let t = html.replace(/<script[\s\S]*?<\/script>/gi, ' ')
  t = t.replace(/<style[\s\S]*?<\/style>/gi, ' ')
  // remove all tags
  t = t.replace(/<[^>]+>/g, ' ')
  // decode basic entities
  t = decodeEntities(t)
  // collapse whitespace
  t = t.replace(/\s+/g, ' ').trim()
  return t
}

function localSummarize(plaintext, siteName) {
  if (!plaintext || !plaintext.length) return siteName || null
  // take the first 800 characters to avoid huge summaries
  const snippet = plaintext.slice(0, 800)
  // split into sentences by simple punctuation
  const sents = snippet.split(/[\.\!?]\s+/).map(s => s.trim()).filter(Boolean)
  let out = ''
  if (siteName) out += `${siteName} — `
  if (sents.length === 0) out += snippet.slice(0, 200)
  else if (sents.length === 1) out += sents[0]
  else out += sents.slice(0, 2).join('. ') + '.'
  // collapse whitespace
  return out.replace(/\s+/g, ' ').trim()
}

async function aiSummarize(shortContext, siteName) {
  if (!OPENAI_KEY) return null
  const url = `${OPENAI_BASE}/chat/completions`
  const prompt = `Write a concise (1-2 sentence) neutral description of this website for a "Follows" list. Use plain language and avoid judgement. Site context: ${shortContext}`
  try {
    const payload = { model: 'gpt-4o-mini', messages: [{ role: 'user', content: prompt }], max_tokens: 120 }
    const headersObj = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OPENAI_KEY}` }
    // log request payload and headers (mask the key)
    try { console.log('[OpenAI request payload]', JSON.stringify(payload)) } catch (e) {}
    try { console.log('[OpenAI request headers]', { 'Content-Type': 'application/json', Authorization: 'REDACTED' }) } catch (e) {}

    const res = await fetch(url, { method: 'POST', headers: headersObj, body: JSON.stringify(payload) })
    // always capture raw response text for debugging
    const raw = await res.text()
    try { console.log('[OpenAI raw response]', raw) } catch (e) {}
    if (!res.ok) return null
    let data = null
    try { data = JSON.parse(raw) } catch (e) { data = null }
    // get assistant message content only
    const text = data?.choices?.[0]?.message?.content || data?.choices?.[0]?.text || null
    if (text) {
      try { console.log('[OpenAI assistant] ' + text.trim()); } catch(e){}
    }
    if (!text) return null
    return text.trim().replace(/\s+/g, ' ')
  } catch (err) {
    return null
  }
}

// Main
async function main() {
  const files = readOpmlFiles(opmlDir)
  let outlines = []
  for (const f of files) {
    const text = fs.readFileSync(path.join(opmlDir, f), 'utf8')
    outlines = outlines.concat(collectOutlinesFromText(text))
  }

  // dedupe by url or title
  const seen = new Map()
  for (const o of outlines) {
    const key = o.url || `title:${o.title}`
    if (!seen.has(key)) seen.set(key, { title: o.title || o.url, url: o.url || o.title, rss: o.url })
  }

  let normalized = Array.from(seen.values()).sort((a, b) => {
    const aa = (a.title || '').toLowerCase()
    const bb = (b.title || '').toLowerCase()
    if (aa < bb) return -1
    if (aa > bb) return 1
    return 0
  })

  if (limit && Number.isInteger(limit) && limit > 0) {
    normalized = normalized.slice(0, limit)
  }

  if (doDescribe) {
    for (let i = 0; i < normalized.length; i++) {
      const item = normalized[i]
      try {
        const res = await fetchUrl(item.url.replace(/\/feed.*$/i, '/'))
        if (res.ok && res.body) {
          // keep heuristic summary for fallback
          item.description = extractSummary(res.body, item.title)
          const full = extractPlaintext(res.body)
          if (useLocalAi) {
            const local = localSummarize(full, item.title)
            if (local) item.description = local
          } else if (useAi && OPENAI_KEY) {
            // pass the full plaintext as context to the AI
            const context = (full && full.length > 0) ? full : (item.description || item.title || '')
            const ai = await aiSummarize(context, item.title)
            if (ai) item.description = ai
          }
        } else {
          item.description = `(unreachable: ${res.status || res.error || 'unknown'})`
        }
      } catch (err) {
        item.description = `(error: ${err.message})`
      }
      // polite pause
      await new Promise(r => setTimeout(r, 150))
    }
  }

  const html = buildFollowsHtml(normalized)
  // write atomically
  const tmp = outFile + '.tmp'
  fs.writeFileSync(tmp, html, 'utf8')
  fs.renameSync(tmp, outFile)
  console.log('Wrote', outFile)
}

main().catch(err => { console.error(err); process.exit(1) })
