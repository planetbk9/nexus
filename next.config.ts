import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Optimize for Vercel free plan deployment
  images: {
    // Allow YouTube thumbnail images
    remotePatterns: [
      {
        protocol: "https",
        hostname: "img.youtube.com",
        pathname: "/vi/**",
      },
      {
        protocol: "https",
        hostname: "i.ytimg.com",
        pathname: "/**",
      },
    ],
    // Use built-in image optimization (included in Vercel free plan)
    formats: ["image/avif", "image/webp"],
  },
  // Reduce bundle size — exclude server-only packages from client bundles
  serverExternalPackages: [],
};

export default nextConfig;
