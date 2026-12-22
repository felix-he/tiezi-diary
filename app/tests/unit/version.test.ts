import "../setup";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getAppVersion, MANIFEST_VERSION_NAME, versionNameFromManifestJsonc } from "@/config/version";

describe("getAppVersion", () => {
  it("matches versionName in manifest.json", () => {
    const text = readFileSync(path.resolve(__dirname, "../../src/manifest.json"), "utf8");
    const name = versionNameFromManifestJsonc(text);
    expect(name).toMatch(/^\d+\.\d+\.\d+$/);
    expect(MANIFEST_VERSION_NAME).toBe(name);
    expect(getAppVersion()).toBe(`v${name}`);
  });
});
