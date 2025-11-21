#!/usr/bin/env node

(async () => {
  try {
    const { publishSite } = await import('./publish.mjs')
    await publishSite({ tasks: ['pages'] })
  } catch (err) {
    console.error(err)
    process.exit(1)
  }
})()