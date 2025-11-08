import { readFileSync } from 'fs'
import path from 'path'

const followsDir = path.join(process.cwd(), 'markdown', 'follows')

export default async function handler(req, res) {
  if (req.method === 'GET') {
    try {
      let { filename } = req.query
      let i = filename.lastIndexOf('.')
      //filename = filename.slice(0, i)
      if (!filename) {
        return res.status(400).json({ error: 'Filename is required' })
      }

      const filePath = path.join(followsDir, filename)
      // Security check: ensure file is within follows directory
      if (!filePath.startsWith(followsDir)) {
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

