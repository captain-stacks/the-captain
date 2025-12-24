// /pages/api/rss.js
import fetch from 'node-fetch';

export const config = {
  runtime: 'nodejs',
};

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    // Fetch the RSS feed from the blog
    const response = await fetch('https://blog.thecaptain.dev/feed/', {
      method: 'GET',
      headers: {
        'User-Agent': 'thecaptain.dev RSS Proxy',
      },
    });

    if (!response.ok) {
      return res.status(response.status).json({ 
        error: `Failed to fetch RSS feed: ${response.statusText}` 
      });
    }

    const rssContent = await response.text();

    // Set appropriate headers for RSS/XML content
    res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    
    // Return the RSS content
    res.status(200).send(rssContent);
  } catch (error) {
    console.error('Error fetching RSS feed:', error);
    res.status(500).json({ error: error.message });
  }
}

