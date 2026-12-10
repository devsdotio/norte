import { defineConfig } from "vitest/config";

// Own config so Vitest stops here instead of picking up a vite.config.ts from a parent folder.
// Tests cover pure logic in src/ (no React Native rendering).
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
