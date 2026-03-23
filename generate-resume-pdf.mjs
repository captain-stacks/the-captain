#!/usr/bin/env node
/**
 * Renders public/resume.html to public/resume.pdf using Chromium headless.
 * Set CHROMIUM_PATH (or CHROME_PATH) if `which chromium` does not find a binary.
 */
import { spawnSync } from 'child_process'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname)
const resumeHtml = path.join(ROOT, 'public', 'resume.html')
const outPdf = path.join(ROOT, 'public', 'resume.pdf')

function findChromium() {
  const env = process.env.CHROMIUM_PATH || process.env.CHROME_PATH
  if (env) return env
  for (const name of ['chromium', 'chromium-browser', 'google-chrome-stable', 'google-chrome']) {
    const r = spawnSync('which', [name], { encoding: 'utf8' })
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim()
  }
  return null
}

const chromium = findChromium()
if (!chromium) {
  console.error('No Chromium/Chrome found. Install chromium or set CHROMIUM_PATH.')
  process.exit(1)
}

const fileUrl = pathToFileUrl(resumeHtml)
const args = [
  '--headless=new',
  '--disable-gpu',
  '--no-pdf-header-footer',
  `--print-to-pdf=${outPdf}`,
  fileUrl,
]

const result = spawnSync(chromium, args, { stdio: 'inherit' })
if (result.status !== 0) {
  process.exit(result.status ?? 1)
}
console.log(`Wrote ${path.relative(ROOT, outPdf)}`)

function pathToFileUrl(absPath) {
  const p = path.resolve(absPath)
  const urlPath = p.split(path.sep).join('/')
  const prefix = urlPath.startsWith('/') ? 'file://' : 'file:///'
  return prefix + urlPath
}
