import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPageSafeAreaStyle } from "@/utils/safe-area";

describe("getPageSafeAreaStyle", () => {
  let systemInfo: {
    screenHeight?: number;
    statusBarHeight?: number;
    safeArea?: { top?: number; bottom?: number };
  };

  beforeEach(() => {
    systemInfo = {
      screenHeight: 932,
      statusBarHeight: 54,
      safeArea: { top: 54, bottom: 898 },
    };
    vi.stubGlobal("uni", { getWindowInfo: () => systemInfo });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses runtime top and bottom safe-area insets", () => {
    expect(getPageSafeAreaStyle()).toEqual({
      "--safe-area-inset-top": "54px",
      "--safe-area-inset-bottom": "34px",
    });
  });

  it("leaves the bottom CSS fallback when runtime safe-area data is missing", () => {
    systemInfo = {
      statusBarHeight: 54,
      safeArea: { top: 54 },
    };

    expect(getPageSafeAreaStyle()).toEqual({
      "--safe-area-inset-top": "54px",
    });
  });
});
