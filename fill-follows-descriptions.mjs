#!/usr/bin/env node
import fs from 'fs'
import path from 'path'
import http from 'http'
import https from 'https'

const root = '/home/laptop/Downloads/the-captain'
const filePath = path.join(root, 'public', 'follows.html')

function fetchUrl(url, timeout = 8000, redirects = 5) {
  return new Promise((resolve, reject) => {
    try {
      const parsed = new URL(url)
      const lib = parsed.protocol === 'https:' ? https : http
      const options = { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; the-captain-bot/1.0)' }, timeout }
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

function stripTags(s) {
  return s.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
}

function decodeEntities(s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
}

function truncate(s, n = 200) {
  if (!s) return ''
  if (s.length <= n) return s
  return s.slice(0, n).trim().replace(/[,;\s]+[^,;\s]*$/, '') + '…'
}

function extractSummary(html, siteName) {
  if (!html) return null
  // meta description
  let m = html.match(/<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i)
  if (!m) m = html.match(/<meta\s+content=["']([^"']+)["']\s+name=["']description["']/i)
  if (!m) m = html.match(/<meta\s+property=["']og:description["']\s+content=["']([^"']+)["']/i)
  if (m && m[1]) return decodeEntities(truncate(stripTags(m[1])))

  // long description in og:description or twitter:description
  m = html.match(/<meta\s+name=["']twitter:description["']\s+content=["']([^"']+)["']/i)
  if (m && m[1]) return decodeEntities(truncate(stripTags(m[1])))

  // title
  m = html.match(/<title>([^<]+)<\/title>/i)
  if (m && m[1]) return decodeEntities(truncate(m[1]))

  // first paragraph
  m = html.match(/<p[^>]*>([\s\S]*?)<\/p>/i)
  if (m && m[1]) return decodeEntities(truncate(stripTags(m[1])))

  // fallback to site name
  return siteName ? `Personal site / blog: ${siteName}` : null
}

async function main() {
  if (!fs.existsSync(filePath)) {
    console.error('follows.html not found at', filePath)
    process.exit(1)
  }
  const html = fs.readFileSync(filePath, 'utf8')

  const entryRe = /<div class="row">\s*<div class="site"><a[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a><\/div>\s*<div class="rss"><a[^>]*href="([^"]+)"[^>]*>([^<]*)<\/a><\/div>\s*<\/div>\s*<div class="row desc[^"]*">([\s\S]*?)<\/div>/gi

  const entries = []
  let m
  while ((m = entryRe.exec(html))) {
    entries.push({ siteUrl: m[1], siteName: stripTags(decodeEntities(m[2])), rssUrl: m[3], rssText: stripTags(decodeEntities(m[4])), descHtml: m[5] })
  }

  console.log('Found', entries.length, 'entries')
  if (entries.length === 0) process.exit(0)

  const results = []
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    process.stdout.write(`(${i+1}/${entries.length}) ${e.siteUrl} ... `)
    try {
      const res = await fetchUrl(e.siteUrl, 8000)
      if (res.ok && res.body) {
        const summary = extractSummary(res.body, e.siteName) || '(no summary)'
        results.push({ ...e, summary })
        console.log('ok')
      } else {
        const summary = `(unreachable: ${res.status || res.error || 'unknown'})`
        results.push({ ...e, summary })
        console.log('failed')
      }
    } catch (err) {
      results.push({ ...e, summary: `(error: ${err.message})` })
      console.log('error')
    }
    // small delay to be polite
    await new Promise(r => setTimeout(r, 250))
  }

  // replace description blocks in original html
  let out = html
  let idx = 0
  out = out.replace(entryRe, (all, sUrl, sName, rUrl, rText, oldDesc) => {
    const entry = results[idx++] || { summary: '(no summary)' }
    const safe = entry.summary.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    return `<div class="row">\n          <div class="site"><a href="${sUrl}" target="_blank" rel="noopener">${sName}</a></div>\n          <div class="rss"><a href="${rUrl}" target="_blank" rel="noopener">${rText}</a></div>\n        </div>\n        <div class="row desc muted">${safe}</div>`
  })

  // write backup
  fs.copyFileSync(filePath, filePath + '.bak')
  fs.writeFileSync(filePath, out, 'utf8')
  console.log('Updated', filePath, '- backup at', filePath + '.bak')
}

main().catch(err => { console.error(err); process.exit(1) })
