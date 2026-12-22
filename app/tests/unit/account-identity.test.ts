import "../setup";
import { describe, expect, it } from "vitest";
import { detectIdentity } from "@/data/account-identity";
import type { LocalUser } from "@/seed/types";

function user(partial: LocalUser): LocalUser {
  return partial;
}

describe("detectIdentity", () => {
  it("fresh when no previous user", () => {
    expect(detectIdentity(null, user({ userId: "2", openid: "o-b" }))).toBe("fresh");
    expect(detectIdentity(undefined, user({ userId: "2", openid: "o-b" }))).toBe("fresh");
    expect(detectIdentity(user({ userId: "" }), user({ userId: "2", openid: "o-b" }))).toBe(
      "fresh"
    );
  });

  it("bind when guest then server account", () => {
    expect(
      detectIdentity(user({ userId: "u-abc123" }), user({ userId: "2", openid: "o-b" }))
    ).toBe("bind");
  });

  it("same when openid matches even if uid changed", () => {
    expect(
      detectIdentity(
        user({ userId: "10", openid: "o-a" }),
        user({ userId: "11", openid: "o-a" })
      )
    ).toBe("same");
  });

  it("switch when openids differ", () => {
    expect(
      detectIdentity(
        user({ userId: "10", openid: "o-a" }),
        user({ userId: "12", openid: "o-b" })
      )
    ).toBe("switch");
  });

  it("switches accounts when the same uid has a different openid", () => {
    expect(detectIdentity({ userId: "10", openid: "a" }, { userId: "10", openid: "b" })).toBe("switch");
  });
});
