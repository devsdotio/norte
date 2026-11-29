import path from "node:path";
import type { NextConfig } from "next";

/** pnpm workspace link can break on Windows — resolve monorepo package explicitly. */
const sharedEntry = path.resolve(process.cwd(), "../../packages/shared/src/index.ts");

const nextConfig: NextConfig = {
  transpilePackages: ["@sugo/shared"],
  webpack: (config) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      "@sugo/shared": sharedEntry,
    };
    return config;
  },
};

export default nextConfig;