/** 复制本文件为 env.local.ts 做本机联调（gitignore）。发行包用 env.pro.ts。 */
export interface AppEnv {
  /** 微信小程序 AppID（与 manifest.json mp-weixin.appid 一致，仅展示/调试） */
  weixinAppId: string;
  /** 自建后端根地址，不含末尾斜杠。本地联调可用 http://127.0.0.1:8787 */
  apiBaseUrl: string;
}

export const env: AppEnv = {
  weixinAppId: "wx0000000000000000",
  apiBaseUrl: "",
};

export function hasApiBase(e: AppEnv = env): boolean {
  return Boolean(e.apiBaseUrl);
}
