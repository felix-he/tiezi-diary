import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * `@app-env` 别名解析规则（vite 与 vitest 共用，避免两处逻辑漂移）。
 *
 * - production（发行构建）→ src/config/env.pro.ts
 * - 其他模式（development / test）→ src/config/env.local.ts，不存在时回退 src/config/env.example.ts
 *
 * 注意：src/config/env.local.ts 是本机文件（已 gitignore），缺失属正常情况。
 */
export function resolveEnvFile(mode: string, rootDir: string = __dirname): string {
  if (mode === "production") {
    return resolve(rootDir, "src/config/env.pro.ts");
  }
  const local = resolve(rootDir, "src/config/env.local.ts");
  return existsSync(local)
    ? local
    : resolve(rootDir, "src/config/env.example.ts");
}
