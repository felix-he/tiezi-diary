<template>
  <view v-if="photos.length" class="share-photo-strip">
    <PhotoPrint
      v-for="photo in photos"
      :key="photo.id"
      class="small-photo"
      :src="photo.previewUrl"
      :alt="photo.altText"
      width="233rpx"
      height="145rpx"
      :rotate="photo.rotationDeg"
      radius="photo"
      matte="white"
      shadow
    />
  </view>
</template>

<script setup lang="ts">
import type { PhotoAsset } from "@/contracts";
import PhotoPrint from "@/components/design-system/PhotoPrint.vue";

defineProps<{ photos: readonly PhotoAsset[] }>();
</script>

<style lang="scss" scoped>
.share-photo-strip {
  display: flex;
  justify-content: center;
  gap: 20rpx;
}

.small-photo {
  flex-shrink: 0;
}
</style>

