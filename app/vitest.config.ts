import path from "node:path";
import { defineConfig } from "vitest/config";
import { resolveEnvFile } from "./env-alias";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // 与 vite.config.ts 共用同一套规则：优先 env.local.ts，缺失回退 env.example.ts。
      "@app-env": resolveEnvFile("test", __dirname),
    },
  },
});
