import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server (`.next/standalone/server.js`) for the Docker image deployed on Render.
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  // `mongodb` is already on Next's default server-externals list; unpdf ships a pdf.js build that must not be re-bundled.
  serverExternalPackages: ["unpdf"],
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
