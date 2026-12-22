<template>
  <view class="diary-photo-stack">
    <view
      v-for="(photo, index) in photos"
      :key="photo.id"
      class="diary-photo-stack__item"
    >
      <PhotoPrint
        v-if="photo.previewUrl"
        :src="photo.previewUrl"
        :alt="photo.altText"
        :rotate="diaryPhotoDisplayRotateDeg(index)"
        width="100%"
        height="auto"
        radius="none"
      />
      <text v-if="photo.caption" class="diary-photo-stack__caption">{{ photo.caption }}</text>
    </view>
  </view>
</template>

<script lang="ts">
export default {
  options: {
    virtualHost: true,
    styleIsolation: "apply-shared",
  },
};
</script>

<script setup lang="ts">
import PhotoPrint from "@/components/design-system/PhotoPrint.vue";
import { diaryPhotoDisplayRotateDeg } from "@/components/diary-baseline/diary-photo-tilt";
import type { PhotoAsset } from "@/contracts";

withDefaults(
  defineProps<{
    componentPin?: boolean;
    photos: readonly PhotoAsset[];
  }>(),
  { componentPin: true },
);
</script>

<style lang="scss" scoped>
@use "../../styles/tokens.scss" as *;
@use "../../styles/fonts.scss" as *;

.diary-photo-stack {
  display: flex;
  flex-direction: column;
  gap: $space-source-24;
  margin: $space-source-16 $space-source-9 $space-source-14;
}

.diary-photo-stack__caption {
  @include ds-font-sans;
  display: block;
  margin-top: $space-source-9;
  color: $color-muted;
  font-size: $font-size-11;
  line-height: $line-height-tight;
  text-align: center;
}
</style>
