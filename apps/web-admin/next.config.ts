import path from "node:path";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

/** pnpm workspace link can break on Windows — resolve monorepo package explicitly. */
const sharedEntry = path.resolve(process.cwd(), "../../packages/shared/src/index.ts");

const nextConfig = (phase: string): NextConfig => ({
  // `next dev` gets its own folder, so a build (`pnpm verify`) can run without breaking the dev server.
  distDir: phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next",
  transpilePackages: ["@norte/shared"],
  experimental: {
    // Going back to an admin page within 5 minutes shows it at once from the browser's memory. Saving anything,
    // signing out, reloading, or clicking the current page in the sidebar clears it.
    staleTimes: { dynamic: 300 },
  },
  webpack: (config) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      "@norte/shared": sharedEntry,
    };
    return config;
  },
});

export default nextConfig;