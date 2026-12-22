import "../setup";
import { describe, expect, it } from "vitest";
import {
  FEEDBACK_CONTENT_MAX,
  FEEDBACK_TYPES,
  validateFeedback,
} from "@/data/feedback";
import { isLegalKind, LEGAL_BODIES, LEGAL_TITLES } from "@/data/legal";

describe("validateFeedback", () => {
  it("defaults first chip is bug", () => {
    expect(FEEDBACK_TYPES[0].id).toBe("bug");
    expect(FEEDBACK_TYPES.map((t) => t.label)).toEqual(["问题反馈", "功能建议", "其他"]);
  });

  it("rejects empty content", () => {
    expect(validateFeedback({ type: "bug", content: "  ", contact: "" })).toBe("请填写反馈内容");
  });

  it("rejects overlong content", () => {
    expect(
      validateFeedback({ type: "feature", content: "字".repeat(FEEDBACK_CONTENT_MAX + 1), contact: "" })
    ).toBe("内容不超过 500 字");
  });

  it("accepts trimmed content", () => {
    expect(validateFeedback({ type: "other", content: " 想加筛选 ", contact: "wx" })).toBeNull();
  });
});

describe("legal copy", () => {
  it("has terms and privacy bodies", () => {
    expect(isLegalKind("terms")).toBe(true);
    expect(isLegalKind("privacy")).toBe(true);
    expect(isLegalKind("other")).toBe(false);
    expect(LEGAL_TITLES.terms).toBe("用户协议");
    expect(LEGAL_TITLES.privacy).toBe("隐私政策");
    expect(LEGAL_BODIES.terms.length).toBeGreaterThan(20);
    expect(LEGAL_BODIES.privacy.length).toBeGreaterThan(20);
  });
});
