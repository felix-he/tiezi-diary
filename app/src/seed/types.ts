export type TieziMood = "thinking" | "like" | "happy";

export type ExerciseOrigin = "capture" | "talk";

export interface UserProfile {
  nick: string;
  years: string;
  goal: string;
  streakDays: number;
  encourageCount: number;
  avatarPath?: string;
  penStyle?: import("@/contracts").PenStyle;
}

export interface LocalUser {
  userId: string;
  openid?: string;
  loginAt?: string;
}
