#!/usr/bin/env node
import { publishSite } from './publish.mjs'

publishSite({ tasks: ['microblog'] }).catch(err => {
  console.error(err)
  process.exit(1)
})
