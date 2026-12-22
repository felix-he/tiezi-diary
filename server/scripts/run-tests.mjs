/** Windows-safe test runner: tsx --test does not expand globs in npm. */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "tests");
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".test.ts"))
  .map((f) => path.join("tests", f));
const r = spawnSync("npx", ["tsx", "--test", ...files], {
  stdio: "inherit",
  cwd: root,
  shell: true,
  env: process.env,
});
process.exit(r.status ?? 1);
