#!/usr/bin/env node
import { publishSite } from './publish.mjs'

publishSite({ tasks: ['blog', 'index', 'rss'] })
  .catch(err => {
    console.error(err)
    process.exit(1)
  })