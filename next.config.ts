import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Keep Turbopack rooted at this repo — a stray package-lock.json in the
  // parent directory otherwise triggers a build warning.
  turbopack: {
    root: path.join(__dirname),
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'covers.openlibrary.org',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'openlibrary.org',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        pathname: '/**',
      },
    ],
  },
  async redirects() {
    return [
      {
        source: '/avant-garde',
        destination: '/',
        permanent: false,
      },
      {
        source: '/avant-garde.html',
        destination: '/',
        permanent: false,
      },
    ];
  },
};

export default nextConfig;

