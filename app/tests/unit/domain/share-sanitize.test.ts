/** 验证分享入口参数的读取。 */
import { describe, expect, it } from "vitest";
import { parseShareIngress } from "@/domain/share-sanitize";

describe("share ingress", () => {
  it("parses share ingress query", () => {
    const p = parseShareIngress({ from: "share", d: "d1", u: "u1" });
    expect(p.fromShare).toBe(true);
    expect(p.diaryId).toBe("d1");
    expect(p.userId).toBe("u1");
  });
});
