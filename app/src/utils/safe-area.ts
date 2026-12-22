type WxWindowInfo = {
  safeArea?: { top?: number; bottom?: number };
  statusBarHeight?: number;
  screenHeight?: number;
};

function readWindowInfo(): WxWindowInfo {
  const reader = (uni as { getWindowInfo?: () => WxWindowInfo }).getWindowInfo;
  if (typeof reader !== "function") return {};
  return reader();
}

export function getPageSafeAreaStyle(): Record<string, string> {
  // #ifdef MP-WEIXIN
  const systemInfo = readWindowInfo();
  const safeAreaTop = systemInfo.safeArea?.top;
  const top =
    typeof safeAreaTop === "number" && safeAreaTop > 0
      ? safeAreaTop
      : systemInfo.statusBarHeight;
  const screenHeight = systemInfo.screenHeight;
  const safeAreaBottom = systemInfo.safeArea?.bottom;
  const bottom =
    typeof screenHeight === "number" &&
    Number.isFinite(screenHeight) &&
    screenHeight > 0 &&
    typeof safeAreaBottom === "number" &&
    Number.isFinite(safeAreaBottom) &&
    safeAreaBottom >= 0 &&
    safeAreaBottom <= screenHeight
      ? screenHeight - safeAreaBottom
      : undefined;

  const style: Record<string, string> = {};
  if (typeof top === "number" && Number.isFinite(top) && top > 0) {
    style["--safe-area-inset-top"] = `${top}px`;
  }
  if (typeof bottom === "number") {
    style["--safe-area-inset-bottom"] = `${bottom}px`;
  }

  if (Object.keys(style).length) return style;
  // #endif

  return {};
}
