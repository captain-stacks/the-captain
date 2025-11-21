#!/usr/bin/env node

(async () => {
  try {
    const { publishSite } = await import('./publish.mjs')
    await publishSite({ tasks: ['rss'] })
  } catch (err) {
    console.error(err)
    process.exit(1)
  }
})()