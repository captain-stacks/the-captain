const fs = require('fs')
const path = require('path')
const RSS = require('rss')

const posts = [
  {
    title: "Unconventional Choices: common things I skip",
    file: "/blog/2025/june/don't.html",
    date: "June 25, 2025 4:45 PM"
  },
  {
    title: "Pulling the plug on social media",
    file: "/blog/2025/august/social-media.html",
    date: "August 10, 2025 8:24 AM"
  },
  {
    title: "Pulling the plug on AI",
    file: "/blog/2025/august/ai.html",
    date: "August 10, 2025 7:52 PM"
  },
  {
    title: "Turning the page",
    file: "/blog/2025/september/turning.html",
    date: "September 7, 2025 4:27 PM"
  },
  {
    title: "My approach to budgeting",
    file: "/blog/2025/september/budget.html",
    date: "September 21, 2025 9:06 AM"
  },
  {
    title: "Ten pointless facts about me",
    file: "/blog/2025/october/facts.html",
    date: "October 19, 2025 4:25 AM"
  }
]
const feed = new RSS({
  title: "The Captain's Blog",
  description: "Personal blog of The Captain",
  feed_url: "https://thecaptain.dev/rss.xml",
  site_url: "https://thecaptain.dev",
  language: "en",
  pubDate: new Date().toUTCString(),
})

posts.forEach(post => {
  const filePath = path.join(__dirname, 'public', post.file)
  let fullContent = ''
  try {
    fullContent = fs.readFileSync(filePath, 'utf8')
    //extract content within <section> tags
    const sectionMatch = fullContent.match(/<section>([\s\S]*?)<\/section>/)
    if (sectionMatch && sectionMatch[1]) {
      fullContent = sectionMatch[1].trim()
    }
  } catch (err) {
    console.error(`Error reading file ${filePath}:`, err)
    return
  }
  const url = `https://thecaptain.dev${post.file.split('.')[0]}`
  feed.item({
    title: post.title,
    description: fullContent,
    url: url,
    guid: post.url,
    date: post.date,
  })
})

const xml = feed.xml({ indent: true })
const outputPath = path.join(__dirname, 'public', 'rss.xml')
fs.writeFileSync(outputPath, xml, 'utf8')
console.log(`RSS feed written to ${outputPath}`)