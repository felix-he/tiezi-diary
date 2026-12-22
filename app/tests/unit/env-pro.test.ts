import { describe, expect, it } from "vitest";
import { env as proEnv } from "../../src/config/env.pro";

describe("env.pro", () => {
  it("uses public self-host placeholders instead of a live publisher host", () => {
    expect(proEnv.weixinAppId).toBe("wx0000000000000000");
    expect(proEnv.apiBaseUrl).toBe("http://127.0.0.1:8787");
  });
});
