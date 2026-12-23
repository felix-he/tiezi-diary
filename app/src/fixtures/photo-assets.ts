import capturePreviewUrl from "@/assets/design-system/entry-e14-squat-60kg.jpg";
import butterflyMachineUrl from "@/assets/design-system/entry-e1019-butterfly-machine.jpg";
import firstGymVisitUrl from "@/assets/design-system/entry-e1005-first-gym-visit.jpg";
import squatUrl from "@/assets/design-system/entry-e14-squat-60kg.jpg";
import dumbbellUrl from "@/assets/design-system/entry-e13-dumbbell-curl-12kg.jpg";
import benchRackUrl from "@/assets/design-system/entry-e1026-bench-rack.jpg";
import type { PhotoAsset } from "@/contracts";
import { deepFreeze } from "./freeze";

export interface PhotoAssetSourceMapping {
  readonly photoId: string;
  readonly assetId: "e1005" | "e1019" | "e1026" | "e13" | "e14";
  readonly sourceFile: string;
  readonly sha256: string;
}

/** 演示照片映射到 app/src/assets/design-system 下的真实训练照片。 */
export const PHOTO_ASSET_SOURCE_MAP: readonly PhotoAssetSourceMapping[] = deepFreeze([
  {
    photoId: "p-e14-main",
    assetId: "e14",
    sourceFile: "src/assets/design-system/entry-e14-squat-60kg.jpg",
    sha256: "1484fae5f236c03f86c5cefc37bf041cb8f9dccfed955ac63bd13c7926cc3d78",
  },
  {
    photoId: "p-e14-equipment",
    assetId: "e1019",
    sourceFile: "src/assets/design-system/entry-e1019-butterfly-machine.jpg",
    sha256: "33622b76348044447c973accfb3ad17e7a9d62fb42a39baac2a31fc16894d6a3",
  },
  {
    photoId: "p-e14-gym",
    assetId: "e1005",
    sourceFile: "src/assets/design-system/entry-e1005-first-gym-visit.jpg",
    sha256: "392c1f75a8d7d8105d707c32315907c0418b9bf3163796b88907470743a76a76",
  },
  {
    photoId: "p-e13-main",
    assetId: "e13",
    sourceFile: "src/assets/design-system/entry-e13-dumbbell-curl-12kg.jpg",
    sha256: "37fd036302e3f9c525d7634774fb7b94ec753ba8b07ac70bd678f13c576d3877",
  },
  {
    photoId: "p-e1026-main",
    assetId: "e1026",
    sourceFile: "src/assets/design-system/entry-e1026-bench-rack.jpg",
    sha256: "ed1568e808a2fa452848a40cb6c8830661aa159f4370afe7b165a353d8e20140",
  },
  {
    photoId: "p-e1019-main",
    assetId: "e1019",
    sourceFile: "src/assets/design-system/entry-e1019-butterfly-machine.jpg",
    sha256: "33622b76348044447c973accfb3ad17e7a9d62fb42a39baac2a31fc16894d6a3",
  },
  {
    photoId: "p-e1005-main",
    assetId: "e1005",
    sourceFile: "src/assets/design-system/entry-e1005-first-gym-visit.jpg",
    sha256: "392c1f75a8d7d8105d707c32315907c0418b9bf3163796b88907470743a76a76",
  },  {
    photoId: "p-capture-preview",
    assetId: "e14",
    sourceFile: "src/assets/design-system/entry-e14-squat-60kg.jpg",
    sha256: "1484fae5f236c03f86c5cefc37bf041cb8f9dccfed955ac63bd13c7926cc3d78",
  },
  {
    photoId: "p-share-hero",
    assetId: "e14",
    sourceFile: "src/assets/design-system/entry-e14-squat-60kg.jpg",
    sha256: "1484fae5f236c03f86c5cefc37bf041cb8f9dccfed955ac63bd13c7926cc3d78",
  },
]);

export const PHOTO_ASSETS: readonly PhotoAsset[] = deepFreeze([
  {
    id: "p-e14-main",
    entryId: "e14",
    role: "primary",
    originalUrl: squatUrl,
    previewUrl: squatUrl,
    thumbnailUrl: squatUrl,
    width: 640,
    height: 427,
    caption: "深蹲架 · 今天",
    altText: "深蹲架上的杠铃与配重片",
    sortOrder: 0,
    rotationDeg: -0.8,
    source: "camera",
    uploadState: "uploaded",
    checksum: "1484fae5f236c03f86c5cefc37bf041cb8f9dccfed955ac63bd13c7926cc3d78",
  },
  {
    id: "p-e14-equipment",
    entryId: "e14",
    role: "gallery",
    originalUrl: butterflyMachineUrl,
    previewUrl: butterflyMachineUrl,
    thumbnailUrl: butterflyMachineUrl,
    width: 640,
    height: 426,
    caption: "器械区 · 今天",
    altText: "今天的器械区训练照片",
    sortOrder: 1,
    rotationDeg: 1.2,
    source: "camera",
    uploadState: "uploaded",
    checksum: "33622b76348044447c973accfb3ad17e7a9d62fb42a39baac2a31fc16894d6a3",
  },
  {
    id: "p-e14-gym",
    entryId: "e14",
    role: "gallery",
    originalUrl: firstGymVisitUrl,
    previewUrl: firstGymVisitUrl,
    thumbnailUrl: firstGymVisitUrl,
    width: 640,
    height: 360,
    caption: "馆内景 · 今天",
    altText: "今天训练所在的铁馆内景",
    sortOrder: 2,
    rotationDeg: -1.4,
    source: "camera",
    uploadState: "uploaded",
    checksum: "392c1f75a8d7d8105d707c32315907c0418b9bf3163796b88907470743a76a76",
  },
  {
    id: "p-e13-main",
    entryId: "e13",
    role: "primary",
    originalUrl: dumbbellUrl,
    previewUrl: dumbbellUrl,
    thumbnailUrl: dumbbellUrl,
    width: 640,
    height: 427,
    caption: "哑铃弯举 12 公斤 × 10",
    altText: "哑铃弯举训练照片",
    sortOrder: 0,
    rotationDeg: 0,
    source: "camera",
    uploadState: "uploaded",
    checksum: "37fd036302e3f9c525d7634774fb7b94ec753ba8b07ac70bd678f13c576d3877",
  },
  {
    id: "p-e1026-main",
    entryId: "e1026",
    role: "primary",
    originalUrl: benchRackUrl,
    previewUrl: benchRackUrl,
    thumbnailUrl: benchRackUrl,
    width: 640,
    height: 480,
    caption: "卧推架，第一次觉得亲切",
    altText: "卧推架训练照片",
    sortOrder: 0,
    rotationDeg: 0,
    source: "camera",
    uploadState: "uploaded",
    checksum: "ed1568e808a2fa452848a40cb6c8830661aa159f4370afe7b165a353d8e20140",
  },
  {
    id: "p-e1019-main",
    entryId: "e1019",
    role: "primary",
    originalUrl: butterflyMachineUrl,
    previewUrl: butterflyMachineUrl,
    thumbnailUrl: butterflyMachineUrl,
    width: 640,
    height: 426,
    caption: "认识了蝴蝶机",
    altText: "蝴蝶机训练照片",
    sortOrder: 0,
    rotationDeg: 0,
    source: "camera",
    uploadState: "uploaded",
    checksum: "33622b76348044447c973accfb3ad17e7a9d62fb42a39baac2a31fc16894d6a3",
  },
  {
    id: "p-e1005-main",
    entryId: "e1005",
    role: "primary",
    originalUrl: firstGymVisitUrl,
    previewUrl: firstGymVisitUrl,
    thumbnailUrl: firstGymVisitUrl,
    width: 640,
    height: 360,
    caption: "第一次走进铁馆",
    altText: "第一次走进铁馆的照片",
    sortOrder: 0,
    rotationDeg: 0,
    source: "camera",
    uploadState: "uploaded",
    checksum: "392c1f75a8d7d8105d707c32315907c0418b9bf3163796b88907470743a76a76",
  },  {
    id: "p-capture-preview",
    entryId: "e14",
    role: "capture_preview",
    originalUrl: capturePreviewUrl,
    previewUrl: capturePreviewUrl,
    thumbnailUrl: capturePreviewUrl,
    width: 640,
    height: 427,
    caption: "已对焦 · 杠铃与片数可见",
    altText: "已对焦的杠铃深蹲取景预览",
    sortOrder: 0,
    rotationDeg: -0.8,
    source: "camera",
    uploadState: "local",
    checksum: "1484fae5f236c03f86c5cefc37bf041cb8f9dccfed955ac63bd13c7926cc3d78",
  },
  {
    id: "p-share-hero",
    entryId: "e14",
    role: "share_hero",
    originalUrl: squatUrl,
    previewUrl: squatUrl,
    thumbnailUrl: squatUrl,
    width: 640,
    height: 427,
    caption: "深蹲",
    altText: "分享卡主图：深蹲架与杠铃",
    sortOrder: 0,
    rotationDeg: -0.8,
    source: "camera",
    uploadState: "uploaded",
    checksum: "1484fae5f236c03f86c5cefc37bf041cb8f9dccfed955ac63bd13c7926cc3d78",
  },
]);

export const PHOTO_ASSET_BY_ID: Readonly<Record<string, PhotoAsset>> = deepFreeze(
  Object.fromEntries(PHOTO_ASSETS.map((asset) => [asset.id, asset]))
);

export const E14_PHOTO_IDS = deepFreeze([
  "p-e14-main",
  "p-e14-equipment",
  "p-e14-gym",
] as const);

export function photoAssetById(id: string): PhotoAsset {
  const asset = PHOTO_ASSET_BY_ID[id];
  if (!asset) throw new Error(`Unknown fixture photo: ${id}`);
  return asset;
}

