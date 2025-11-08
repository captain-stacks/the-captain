import { readFileSync } from 'fs'
import path from 'path'

const opmlDir = path.join(process.cwd(), 'opml')

export default async function handler(req, res) {
  if (req.method === 'GET') {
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

      const content = readFileSync(filePath, 'utf8')
      res.status(200).json({ content, filename })
    } catch (error) {
      res.status(500).json({ error: error.message })
    }
  } else {
    res.setHeader('Allow', ['GET'])
    res.status(405).json({ error: `Method ${req.method} not allowed` })
  }
}

