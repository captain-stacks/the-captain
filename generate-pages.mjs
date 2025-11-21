#!/usr/bin/env node
import { publishSite } from './publish.mjs'

publishSite({ tasks: ['pages'] })
  .catch(err => {
    console.error(err)
    process.exit(1)
  })