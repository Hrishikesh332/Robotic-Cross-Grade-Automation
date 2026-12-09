import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // The dev badge sat on top of the sidebar footer and the activity feed. Errors still show when they happen.
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
