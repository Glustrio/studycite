/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // PDF.js ships a worker we load from /public; large uploads need a bigger body limit.
  experimental: {
    serverActions: {
      bodySizeLimit: "50mb",
    },
  },
};

export default nextConfig;
