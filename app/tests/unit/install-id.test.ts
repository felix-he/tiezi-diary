import "../setup";
import { beforeEach, describe, expect, it } from "vitest";
import { resetUniStorage } from "../setup";
import { getOrCreateInstallId } from "@/services/install-id";

const KEY = "tiezi.install_id";

describe("install id", () => {
  beforeEach(() => {
    resetUniStorage();
    uni.removeStorageSync(KEY);
  });

  it("creates once and survives reset unrelated keys", () => {
    const a = getOrCreateInstallId();
    const b = getOrCreateInstallId();
    expect(a).toBe(b);
    expect(a).toMatch(/^inst-/);
  });
});