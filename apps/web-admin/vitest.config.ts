import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// Own config so Vitest stops here instead of picking up a vite.config.ts from a parent folder.
// Tests cover pure logic in src/; `@/` resolves as in tsconfig, so a test can mock `@/lib/...` modules.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
