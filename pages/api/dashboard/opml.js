import { readdirSync, readFileSync, unlinkSync, statSync } from 'fs'
import path from 'path'

const opmlDir = path.join(process.cwd(), 'opml')

export default async function handler(req, res) {
  if (req.method === 'GET') {
    try {
      const files = readdirSync(opmlDir)
        .filter(file => file.endsWith('.opml') || file.endsWith('.opml.normalized.txt'))
        .map(file => {
          const filePath = path.join(opmlDir, file)
          const stats = statSync(filePath)
          return {
            name: file,
            size: stats.size,
            modified: stats.mtime.toISOString(),
            path: filePath
          }
        })
        .sort((a, b) => b.modified.localeCompare(a.modified))

      res.status(200).json({ files })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  } else if (req.method === 'DELETE') {
    try {
      const { filename } = req.query
      if (!filename) {
        return res.status(400).json({ error: 'Filename is required' })
      }

      const filePath = path.join(opmlDir, filename)
      // Security check: ensure file is within opml directory
      if (!filePath.startsWith(opmlDir)) {
        return res.status(403).json({ error: 'Invalid file path' })
      }

      unlinkSync(filePath)
      res.status(200).json({ success: true })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  } else {
    res.setHeader('Allow', ['GET', 'DELETE'])
    res.status(405).json({ error: `Method ${req.method} not allowed` })
  }
}

