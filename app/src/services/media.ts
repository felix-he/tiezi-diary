/** 微信相册授权失败有多种 errMsg。区分权限拒绝和普通取消，只有拒绝才提示去设置。 */
export function isAlbumPermissionDenied(err: unknown): boolean {
  const message = err instanceof Error && err.message
    ? err.message
    : (err as { errMsg?: string })?.errMsg;
  return /auth deny|authorize|permission|privacy|banned|access denied|user deny|scope\.writePhotosAlbum/i.test(
    message || "",
  );
}

/** 尝试保留压缩后的聊天照片，无法落盘时仍用原临时文件完成当次发送。 */
export function persistLocal(tempFilePath: string): Promise<string> {
  if (typeof uni.getFileSystemManager !== "function") return Promise.resolve(tempFilePath);
  return new Promise((resolve) => {
    const fs = uni.getFileSystemManager();
    fs.saveFile({
      tempFilePath,
      success: (res) => resolve(res.savedFilePath || tempFilePath),
      fail: () => resolve(tempFilePath),
    });
  });
}

/** 送模/上传最长边。不信 compressImage.compressedWidth（开发者工具常忽略）。 */
const MAX_VISION_EDGE = 1280;

function getImageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    uni.getImageInfo({
      src,
      success: (res) => resolve({ width: Number(res.width) || 0, height: Number(res.height) || 0 }),
      fail: (err) => reject(new Error(String((err as { errMsg?: string })?.errMsg || "getImageInfo fail"))),
    });
  });
}

function scaleToMaxEdge(width: number, height: number, maxEdge: number): { w: number; h: number } {
  const edge = Math.max(width, height);
  if (edge <= maxEdge) return { w: width, h: height };
  const r = maxEdge / edge;
  return { w: Math.max(1, Math.round(width * r)), h: Math.max(1, Math.round(height * r)) };
}

type Offscreen2d = {
  getContext: (t: "2d") => {
    drawImage: (img: unknown, x: number, y: number, w: number, h: number) => void;
  };
  createImage: () => {
    onload: (() => void) | null;
    onerror: (() => void) | null;
    src: string;
  };
};

function createOffscreen2d(width: number, height: number): Offscreen2d | null {
  const uniAny = uni as unknown as {
    createOffscreenCanvas?: (opts: { type: string; width: number; height: number }) => Offscreen2d;
  };
  const wxAny = (globalThis as unknown as {
    wx?: { createOffscreenCanvas?: (opts: { type: string; width: number; height: number }) => Offscreen2d };
  }).wx;
  const fn = uniAny.createOffscreenCanvas || wxAny?.createOffscreenCanvas;
  if (!fn) return null;
  try {
    return fn.call(uniAny.createOffscreenCanvas ? uni : wxAny, {
      type: "2d",
      width,
      height,
    });
  } catch {
    return null;
  }
}

/** canvas 按像素真正缩边。compressImage 的 compressedWidth 在开发者工具里经常不生效。 */
function resizeByCanvas(src: string, destW: number, destH: number, jpegQuality: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const canvas = createOffscreen2d(destW, destH);
    if (!canvas) {
      reject(new Error("offscreen canvas unavailable"));
      return;
    }
    const ctx = canvas.getContext("2d");
    const img = canvas.createImage();
    const timer = setTimeout(() => reject(new Error("canvas image load timeout")), 15000);
    img.onerror = () => {
      clearTimeout(timer);
      reject(new Error("canvas image load fail"));
    };
    img.onload = () => {
      try {
        ctx.drawImage(img, 0, 0, destW, destH);
      } catch (e) {
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error("drawImage fail"));
        return;
      }
      uni.canvasToTempFilePath({
        canvas,
        x: 0,
        y: 0,
        width: destW,
        height: destH,
        destWidth: destW,
        destHeight: destH,
        fileType: "jpg",
        quality: jpegQuality,
        success: (res: { tempFilePath?: string }) => {
          clearTimeout(timer);
          if (res.tempFilePath) resolve(res.tempFilePath);
          else reject(new Error("canvasToTempFilePath empty"));
        },
        fail: (err: { errMsg?: string }) => {
          clearTimeout(timer);
          reject(new Error(String(err?.errMsg || "canvasToTempFilePath fail")));
        },
      } as UniApp.CanvasToTempFilePathOptions);
    };
    img.src = src;
  });
}

/** 仅压 JPEG 质量，不传 compressedWidth（该参数不可靠）。 */
function compressQuality(src: string, quality: number): Promise<string> {
  return new Promise((resolve, reject) => {
    uni.compressImage({
      src,
      quality,
      success: (res) => {
        const out = res.tempFilePath || "";
        if (!out) reject(new Error("compressImage empty path"));
        else resolve(out);
      },
      fail: (err) => {
        reject(new Error(String((err as { errMsg?: string })?.errMsg || "compressImage fail")));
      },
    });
  });
}

function fileSizeOf(filePath: string): Promise<number> {
  return new Promise((resolve) => {
    uni.getFileSystemManager().getFileInfo({
      filePath,
      success: (res) => resolve(Number(res.size) || 0),
      fail: () => resolve(0),
    });
  });
}

/**
 * 上传/送模前必须最长边 ≤1280。用 canvas 缩边，再用 compressImage 压体积。
 * 失败抛错，禁止把 4K 原图当成功。
 */
export async function compressForVision(filePath: string): Promise<string> {
  // #ifdef H5
  if (typeof document !== "undefined") return compressWebPhoto(filePath);
  // #endif
  const info = await getImageSize(filePath);
  if (!info.width || !info.height) throw new Error("getImageInfo invalid size");

  let out = filePath;
  const edge = Math.max(info.width, info.height);
  if (edge > MAX_VISION_EDGE) {
    const { w, h } = scaleToMaxEdge(info.width, info.height, MAX_VISION_EDGE);
    out = await resizeByCanvas(filePath, w, h, 0.55);
  }

  const after = await getImageSize(out);
  if (Math.max(after.width, after.height) > MAX_VISION_EDGE) {
    throw new Error(`resize failed: ${after.width}x${after.height}`);
  }

  let size = await fileSizeOf(out);
  if (size > 400 * 1024) {
    out = await compressQuality(out, 40);
    size = await fileSizeOf(out);
  }
  if (size > 800 * 1024) {
    throw new Error(`compressForVision still too large: ${size}`);
  }
  return out;
}

// #ifdef H5
async function compressWebPhoto(filePath: string): Promise<string> {
  const photo = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image load failed"));
    image.src = filePath;
  });
  const size = scaleToMaxEdge(photo.naturalWidth, photo.naturalHeight, MAX_VISION_EDGE);
  if (!size.w || !size.h) throw new Error("image has no dimensions");
  const canvas = document.createElement("canvas");
  canvas.width = size.w;
  canvas.height = size.h;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas unavailable");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, size.w, size.h);
  context.drawImage(photo, 0, 0, size.w, size.h);
  for (const quality of [0.55, 0.4, 0.25]) {
    const data = canvas.toDataURL("image/jpeg", quality);
    if (data.startsWith("data:image/jpeg;base64,") && data.length < 800 * 1024) return data;
  }
  throw new Error("photo exceeds upload size");
}
// #endif
