/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return [
    {
        source: '/',
        destination: '/index.html',
      },
      {
        source: '/:path*/',
        destination: '/:path*.html',
      },
      {
        source: '/:path*',
        destination: '/:path*.html',
      },
    ]
  },
}

module.exports = nextConfig
