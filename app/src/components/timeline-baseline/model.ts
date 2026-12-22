export type TimelineTodayState = "today" | "just_saved" | "past";

export interface TimelineStatusPresentation {
  visible: boolean;
  label: string;
  filled: boolean;
}

export function timelineEntryTarget(id: string): string {
  return `/pages/diary/index?entryId=${encodeURIComponent(id)}&from=timeline`;
}

export function timelineTodayStatus(
  state: TimelineTodayState,
): TimelineStatusPresentation {
  if (state === "just_saved") {
    return {
      visible: true,
      label: "刚写好 · 已收进册子",
      filled: true,
    };
  }

  if (state === "today") {
    return {
      visible: true,
      label: "今天",
      filled: false,
    };
  }

  return {
    visible: false,
    label: "",
    filled: false,
  };
}

export interface TimelineMarkPresentation {
  kind: "seal" | "chip";
  label: string;
}

export function timelineMark(
  stamp: string,
  dateChip: string,
  todayState: TimelineTodayState,
): TimelineMarkPresentation | null {
  if (todayState !== "past") return null;

  if (stamp.includes("连续")) {
    return {
      kind: "seal",
      label: stamp,
    };
  }

  return dateChip
    ? {
        kind: "chip",
        label: dateChip,
      }
    : null;
}

