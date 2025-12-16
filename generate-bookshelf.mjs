#!/usr/bin/env node
import { publishSite } from './publish.mjs'

publishSite({ tasks: ['bookshelf'] })
  .catch(err => {
    console.error(err)
    process.exit(1)
  })
