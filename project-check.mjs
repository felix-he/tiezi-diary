import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Run the client and server type checks, builds, and tests from the repository root.
const root = path.dirname(fileURLToPath(import.meta.url));
const checks = [
  ["app", "type-check"],
  ["app", "test"],
  ["server", "build"],
  ["server", "test"],
];

for (const [directory, script] of checks) {
  const command = `npm run ${script} (${directory}/)`;
  const windows = process.platform === "win32";
  const executable = windows ? process.env.ComSpec || "cmd.exe" : "npm";
  const args = windows
    ? ["/d", "/s", "/c", `npm run ${script}`]
    : ["run", script];
  const result = spawnSync(executable, args, {
    cwd: path.join(root, directory),
    env: process.env,
    stdio: "inherit",
  });
  if (result.error || result.status !== 0) {
    console.error(`Failed: ${command}`);
    if (result.error) console.error(result.error.message);
    process.exitCode = result.status ?? 1;
    break;
  }
}
