/** 聊天照片在设备端缩边，上传后以私有引用跨设备恢复。 */
import { compressForVision, persistLocal } from "@/services/media";
import type { TalkPhoto } from "./talk-storage";

/** 取消选图时保留已选照片，切换账号或日期后放弃本次选择。 */
export async function chooseTalkPhotos(count: number, active: () => boolean): Promise<TalkPhoto[]> {
  const paths = await new Promise<string[]>((resolve) => {
    uni.chooseImage({
      count, sizeType: ["original"], sourceType: ["album", "camera"],
      success: (result) => resolve(Array.isArray(result.tempFilePaths) ? result.tempFilePaths : [result.tempFilePaths]),
      fail: () => resolve([]),
    });
  });
  const photos: TalkPhoto[] = [];
  for (const path of paths.slice(0, count)) {
    if (!active()) return [];
    try {
      const compressed = await compressForVision(path);
      photos.push({ localPath: await persistLocal(compressed) });
    } catch (err) {
      const detail =
        err instanceof Error
          ? err.message
          : String((err as { errMsg?: string })?.errMsg || err);
      console.error("[chooseTalkPhotos] compressForVision failed:", detail, err);
      if (active()) uni.showToast({ title: "照片处理失败，请重新选择", icon: "none" });
    }
  }
  return photos;
}
