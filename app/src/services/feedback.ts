/** 提交意见反馈到 `POST /api/feedback`（须已登录）。 */
import { FEEDBACK_CONTACT_MAX, type FeedbackDraft } from "@/data/feedback";
import { apiRequest, isRecord } from "@/services/api";

interface FeedbackResponse {
  ok: true;
  id: number;
}

function isFeedbackResponse(value: unknown): value is FeedbackResponse {
  return (
    isRecord(value) &&
    value.ok === true &&
    typeof value.id === "number" &&
    Number.isSafeInteger(value.id)
  );
}

export function submitFeedback(draft: FeedbackDraft): Promise<{ ok: true; id: number }> {
  return apiRequest<FeedbackResponse>({
    path: "/api/feedback",
    method: "POST",
    data: {
      type: draft.type,
      content: draft.content.trim(),
      contact: draft.contact.trim().slice(0, FEEDBACK_CONTACT_MAX),
    },
    validate: isFeedbackResponse,
  });
}
