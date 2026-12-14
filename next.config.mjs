/** @type {import('next').NextConfig} */
const nextConfig = {
  // Never package a local presentation database or private credential notes for deploy.
  outputFileTracingExcludes: { "/*": ["./.demo/**/*"] },
};

export default nextConfig;
