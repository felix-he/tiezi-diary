import { APP_ROUTES, appendRouteQuery } from "./routes";

/** 从分享等外部入口直接进入时没有上一页，返回首页。 */
export function back(): void {
  const pages = getCurrentPages();
  if (pages.length > 1) {
    uni.navigateBack();
    return;
  }
  uni.reLaunch({ url: APP_ROUTES.home });
}

export function toLegal(kind: "terms" | "privacy"): void {
  uni.navigateTo({ url: appendRouteQuery("/pages/legal/index", { kind }) });
}

export function toast(title: string): void {
  uni.showToast({ title, icon: "none", duration: 2200 });
}
