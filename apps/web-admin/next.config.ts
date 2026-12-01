import path from "node:path";
import type { NextConfig } from "next";

/** pnpm workspace link can break on Windows — resolve monorepo package explicitly. */
const sharedEntry = path.resolve(process.cwd(), "../../packages/shared/src/index.ts");

const nextConfig: NextConfig = {
  transpilePackages: ["@norte/shared"],
  webpack: (config) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      "@norte/shared": sharedEntry,
    };
    return config;
  },
};

export default nextConfig;