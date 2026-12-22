/** DiaryScreen e14 gallery tilts from design reference; not stored photo rotation. */
const DIARY_PHOTO_DISPLAY_ROTATE_DEG = [-1, 0.8, -0.6] as const;

export function diaryPhotoDisplayRotateDeg(index: number): number {
  const i = Math.floor(index);
  if (!Number.isFinite(i) || i < 0) {
    return DIARY_PHOTO_DISPLAY_ROTATE_DEG[0];
  }
  return DIARY_PHOTO_DISPLAY_ROTATE_DEG[i % DIARY_PHOTO_DISPLAY_ROTATE_DEG.length];
}