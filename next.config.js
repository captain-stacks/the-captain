/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return [
      {
        source: '/',
        destination: '/index.html',
      },
      {
        source: '/:path*',
        destination: '/:path*.html',
      },
    ]
  },
  async redirects() {
    return [
      // blog.thecaptain.dev used to be its own site (Bear Blog); it now just
      // forwards every path to the same post/page under /blog on the main
      // domain, so old permalinks and feed subscriptions keep working.
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'blog.thecaptain.dev' }],
        destination: 'https://thecaptain.dev/blog/:path*',
        permanent: true,
      },
      // The feed used to live at /feed/ on the blog subdomain; after the
      // rule above lands it on /blog/feed, send it the rest of the way to
      // the real file.
      {
        source: '/blog/feed',
        destination: '/blog/feed.xml',
        permanent: true,
      },
      // Old RSS subscribers on the main domain, from before the blog moved
      // to Bear and back.
      {
        source: '/rss.xml',
        destination: '/blog/feed.xml',
        permanent: true,
      },
      {
        source: '/:path+/',
        destination: '/:path+',
        permanent: true,
      },
    ]
  },
}

module.exports = nextConfig
