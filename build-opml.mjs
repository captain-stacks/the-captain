// Node.js script to generate an OPML file from YAML front matter in markdown-like files
// using xml2js for XML generation.

import fs from 'fs'
import path from 'path'
import { Builder } from 'xml2js'

const inputDir = './markdown/follows'  // folder containing the input files
const outputFile = '../../Documents/feeds.opml'

function parseFrontMatter(content) {
  const match = content.match(/---([\s\S]*?)---/)
  if (!match) return {}

  const lines = match[1].split('\n').map(l => l.trim()).filter(Boolean)
  const data = {}
  for (const line of lines) {
    const [key, ...rest] = line.split(':')
    if (!key || !rest.length) continue
    data[key.trim()] = rest.join(':').trim()
  }
  return data
}

function generateOpml(feeds) {
  const builder = new Builder({ headless: false, xmldec: { version: '1.0', encoding: 'UTF-8' } })

  const opmlObject = {
    opml: {
      $: { version: '2.0' },
      head: { title: 'Feed Subscriptions' },
      body: {
        outline: feeds.map(f => ({
          $: {
            text: f.html,
            title: f.html,
            type: 'rss',
            xmlUrl: f.rss,
            htmlUrl: f.html,
            'feeder:notify': true
          }
        }))
      }
    }
  }

  return builder.buildObject(opmlObject)
}

function main() {
  const files = fs.readdirSync(inputDir).filter(f => f.endsWith('.md') || f.endsWith('.txt') || f.endsWith('.yml'))
  const feeds = []

  for (const file of files) {
    const content = fs.readFileSync(path.join(inputDir, file), 'utf-8')
    const data = parseFrontMatter(content)
    if (data.rss && data.html) {
      feeds.push(data)
    }
  }

  const opml = generateOpml(feeds)
  fs.writeFileSync(outputFile, opml, 'utf-8')
  console.log(`Generated ${outputFile} with ${feeds.length} feeds.`)
}

main()
