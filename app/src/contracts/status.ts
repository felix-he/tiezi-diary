import type { AppErrorCode } from "./types";

export interface AppErrorContract {
  readonly code: AppErrorCode;
  readonly httpStatus: number | "local";
  readonly retryable: boolean;
  readonly recoveryAction: string;
}

export const APP_ERROR_CONTRACTS: readonly AppErrorContract[] = [
  { code: "AUTH_REQUIRED", httpStatus: 401, retryable: true, recoveryAction: "重新登录，不丢草稿" },
  { code: "VALIDATION_FAILED", httpStatus: 422, retryable: false, recoveryAction: "定位字段" },
  { code: "UPLOAD_FAILED", httpStatus: 422, retryable: true, recoveryAction: "重拍/重传" },
  { code: "AI_RECOGNITION_FAILED", httpStatus: 502, retryable: true, recoveryAction: "人工选择动作" },
  { code: "AI_DIARY_FAILED", httpStatus: 502, retryable: true, recoveryAction: "再写/手动补写" },
  { code: "AI_REPLY_FAILED", httpStatus: 502, retryable: true, recoveryAction: "再送" },
  { code: "REVISION_CONFLICT", httpStatus: 409, retryable: true, recoveryAction: "加载最新稿，保留本地输入" },
  { code: "RATE_LIMITED", httpStatus: 429, retryable: true, recoveryAction: "显示可重试时间" },
  { code: "STORAGE_PERMISSION_DENIED", httpStatus: "local", retryable: true, recoveryAction: "去设置" },
  { code: "SHARE_CANCELLED", httpStatus: "local", retryable: true, recoveryAction: "非错误，恢复按钮" },
  { code: "NETWORK_OFFLINE", httpStatus: "local", retryable: true, recoveryAction: "本地保存/重试" },
];

export const APP_ERROR_CODE_LIST: readonly AppErrorCode[] = APP_ERROR_CONTRACTS.map(
  (item) => item.code
);
