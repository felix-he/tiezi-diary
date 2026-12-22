import { defineConfig } from "vite";
import uni from "@dcloudio/vite-plugin-uni";
import { resolveEnvFile } from "./env-alias";

export default defineConfig(({ mode }) => ({
  plugins: [uni()],
  resolve: {
    alias: {
      "@app-env": resolveEnvFile(mode),
    },
  },
  css: {
    preprocessorOptions: {
      scss: {
        api: "modern-compiler",
        silenceDeprecations: ["legacy-js-api"],
      },
    },
  },
}));
