/** 上传 / `uni build` 用的生产环境。发布者须改成自己的 AppID 与后端地址。本机联调走 env.local.ts。 */
export interface AppEnv {
  /** 微信小程序 AppID（与 manifest.json mp-weixin.appid 一致，仅展示/调试） */
  weixinAppId: string;
  /** 自建后端根地址，不含末尾斜杠。公开默认指向本机，发布前改成自己的 HTTPS 主机 */
  apiBaseUrl: string;
}

export const env: AppEnv = {
  weixinAppId: "wx0000000000000000",
  apiBaseUrl: "http://127.0.0.1:8787",
};

export function hasApiBase(e: AppEnv = env): boolean {
  return Boolean(e.apiBaseUrl);
}
