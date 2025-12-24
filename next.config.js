/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return [
    {
        source: '/',
        destination: '/index.html',
      },
      {
        source: '/rss.xml',
        destination: '/api/rss',
      },
      {
        source: '/:path*',
        destination: '/:path*.html',
      },
    ]
  },
async redirects() {
    return [
      {
        source: '/:path+/',
        destination: '/:path+',
        permanent: true,
      },
    ]
  },
}

module.exports = nextConfig
