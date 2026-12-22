/** 意见反馈表单常量与客户端校验（与服务端 type 码一致）。 */
export const FEEDBACK_TYPES = [
  { id: "bug" as const, label: "问题反馈" },
  { id: "feature" as const, label: "功能建议" },
  { id: "other" as const, label: "其他" },
];

export type FeedbackTypeId = (typeof FEEDBACK_TYPES)[number]["id"];

export const FEEDBACK_CONTENT_MAX = 500;
export const FEEDBACK_CONTACT_MAX = 64;

export type FeedbackDraft = {
  type: FeedbackTypeId;
  content: string;
  contact: string;
};

export function isFeedbackTypeId(value: string): value is FeedbackTypeId {
  return FEEDBACK_TYPES.some((t) => t.id === value);
}

/** 返回错误文案；通过则 null。 */
export function validateFeedback(draft: FeedbackDraft): string | null {
  if (!isFeedbackTypeId(draft.type)) return "请选择反馈类型";
  const content = draft.content.trim();
  if (!content) return "请填写反馈内容";
  if (content.length > FEEDBACK_CONTENT_MAX) return "内容不超过 500 字";
  return null;
}
