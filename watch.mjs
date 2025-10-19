import { watch } from 'fs'
import { spawn } from 'child_process'
import path from 'path'

const watchDir = path.join('/home/laptop/Downloads/the-captain', 'markdown')
const scriptToRun = path.join('/home/laptop/Downloads/the-captain', 'generate-pages.mjs')

let running = false

function runScript() {
  if (running) return
  running = true
  const proc = spawn('node', [scriptToRun], { stdio: 'inherit' })
  proc.on('exit', () => {
    running = false
  })
}

watch(watchDir, { }, (eventType, filename) => {
  if (filename && (filename.endsWith('.md') || filename.endsWith('.markdown'))) {
    runScript()
  }
})

console.log(`Watching ${watchDir} for changes...`)