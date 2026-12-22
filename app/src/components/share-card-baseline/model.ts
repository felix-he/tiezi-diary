/** 冻结设计样例的模板选择和日期显示。 */
import type { ShareCardVM, ShareTemplate } from "@/contracts";
import {
  E14_SHARE_CARD_FILE_VM,
  E14_SHARE_CARD_LETTER_VM,
} from "@/fixtures";

/** 默认选择信笺版式。 */
export function shareTemplateFromQuery(value: unknown): ShareTemplate {
  return value === "file" ? "file" : "letter";
}

/** 按选择复用同一冻结样例快照。 */
export function selectShareCardVM(template: ShareTemplate): ShareCardVM {
  return template === "file"
    ? E14_SHARE_CARD_FILE_VM
    : E14_SHARE_CARD_LETTER_VM;
}

/** 按分享设计稿格式展示日期。 */
export function shareCardVerticalDate(model: ShareCardVM): string {
  const weekday = model.entryDateDisplay.split(" · ")[1];
  return weekday ? `${model.entryDateCN} · ${weekday}` : model.entryDateCN;
}

/** 展示样例的训练序号。 */
export function shareCardSequenceLabel(model: ShareCardVM): string {
  return model.sequenceNumber > 0 ? `第 ${model.sequenceNumber} 练` : "训练册";
}
