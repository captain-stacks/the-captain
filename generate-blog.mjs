#!/usr/bin/env node
import { publishSite } from './publish.mjs'

publishSite({ tasks: ['index'] })
  .catch(err => {
    console.error(err)
    process.exit(1)
  })