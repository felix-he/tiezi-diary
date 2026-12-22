/** 从 manifest.json（含注释的 JSONC）抽出 versionName。 */
export function versionNameFromManifestJsonc(text: string): string {
  const m = text.match(/"versionName"\s*:\s*"([^"]+)"/);
  return (m?.[1] || "").trim();
}

/**
 * 与 `src/manifest.json` 的 versionName 对齐。
 * uni 编译器不保证 vite `define` 打进 mp-weixin；改版本号时改 manifest，本常量由单测对照。
 */
export const MANIFEST_VERSION_NAME = "2.0.3";

/** 展示为 vX.Y.Z。 */
export function getAppVersion(): string {
  const name = MANIFEST_VERSION_NAME.trim();
  if (!name) return "v0.0.0";
  return name.startsWith("v") ? name : `v${name}`;
}
