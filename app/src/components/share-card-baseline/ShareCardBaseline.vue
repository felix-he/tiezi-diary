<template>
  <view class="share-card" :class="`is-${model.template}`">
    <template v-if="model.template === 'letter'">
      <view class="letter-head">
        <view class="letter-brand">
          <text class="eyebrow">TIEZI JOURNAL</text>
          <StampBadge
            class="sequence-stamp"
            :text="sequenceLabel"
            size="small"
            :rotate="-4"
          />
        </view>
        <text class="vertical-date">{{ verticalDate }}</text>
      </view>

      <view v-if="model.mainPhoto.previewUrl" class="hero-photo-row">
        <PhotoPrint
          class="hero-photo"
          :src="model.mainPhoto.previewUrl"
          :alt="model.mainPhoto.altText"
          width="500rpx"
          height="287rpx"
          :rotate="model.mainPhoto.rotationDeg"
          radius="photo"
          matte="white"
          shadow
        />
      </view>

      <SharePhotoStrip v-if="model.smallPhotos.some((photo) => photo.previewUrl)" class="photo-strip" :photos="model.smallPhotos" />

      <view v-if="model.quote" class="letter-quote">
        <text class="quote-line">「{{ quoteLines[0] }}{{ quoteLines[1] ? "" : "」" }}</text>
        <text v-if="quoteLines[1]" class="quote-line">{{ quoteLines[1] }}」</text>
      </view>
      <text class="letter-stats tabular">{{ model.inlineStatsText }}</text>
    </template>

    <template v-else>
      <view class="file-head">
        <view class="file-brand">
          <text class="eyebrow">TIEZI · TRAINING LOG</text>
          <text class="file-title">{{ sequenceLabel }} · 档案</text>
        </view>
        <StampBadge :text="sequenceLabel" size="small" :rotate="3" />
      </view>

      <view class="stats-table">
        <view
          v-for="row in model.statsRows"
          :key="row.key"
          class="stats-row tabular"
        >
          <text class="stats-label">{{ row.label }}</text>
          <text class="stats-value">{{ row.value }}</text>
        </view>
      </view>

      <SharePhotoStrip v-if="model.smallPhotos.some((photo) => photo.previewUrl)" class="photo-strip" :photos="model.smallPhotos" />
      <text v-if="model.quote" class="file-quote">「{{ model.quote }}」</text>
    </template>

    <view class="card-footer">
      <view class="footer-left">
        <ShareDumbbellMark :size="40" />
        <text class="footer-copy">{{ model.footerLeft }}</text>
      </view>
      <text class="footer-copy">{{ model.footerRight }}</text>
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
import { computed } from "vue";
import type { ShareCardVM } from "@/contracts";
import PhotoPrint from "@/components/design-system/PhotoPrint.vue";
import StampBadge from "@/components/design-system/StampBadge.vue";
import ShareDumbbellMark from "./ShareDumbbellMark.vue";
import SharePhotoStrip from "./SharePhotoStrip.vue";
import {
  shareCardSequenceLabel,
  shareCardVerticalDate,
} from "./model";

const props = withDefaults(
  defineProps<{ componentPin?: boolean; model: ShareCardVM }>(),
  { componentPin: true },
);

const quoteLines = computed(() => [...props.model.quoteLines]);
const verticalDate = computed(() => shareCardVerticalDate(props.model));
const sequenceLabel = computed(() => shareCardSequenceLabel(props.model));
</script>

<style lang="scss" scoped>
@use "../../styles/tokens.scss" as *;
@use "../../styles/fonts.scss" as *;

.share-card {
  position: relative;
  display: flex;
  width: 100%;
  flex-direction: column;
  padding: 36rpx;
  border: 2rpx solid $color-border-edit;
  border-radius: 16rpx;
  background: $color-paper-white;
  box-shadow:
    inset 0 0 0 2rpx $color-accent-stamp-inset,
    $shadow-card-lift;
}

.eyebrow {
  @include ds-font-sans;
  color: $color-accent;
  font-size: $font-size-11;
  font-weight: $font-weight-bold;
  letter-spacing: $letter-spacing-24;
  line-height: $line-height-tight;
}

.tabular {
  @include ds-tabular-nums;
}

.letter-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
}

.letter-brand {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

.sequence-stamp {
  margin-top: 18rpx;
}

.vertical-date {
  @include ds-font-serif;
  @include ds-tabular-nums;
  width: 32rpx;
  height: 229rpx;
  color: $color-muted;
  font-size: $font-size-13;
  letter-spacing: $letter-spacing-24;
  line-height: 1.35;
  writing-mode: vertical-rl;
}

.hero-photo-row {
  display: flex;
  justify-content: center;
  margin-top: -27rpx;
}

.hero-photo {
  transform-origin: center;
}

.photo-strip {
  display: flex;
  justify-content: center;
  gap: 20rpx;
  margin-top: 20rpx;
}

.letter-quote {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-top: 32rpx;
  color: $color-ink;
  text-align: center;
}

.quote-line {
  @include ds-font-serif;
  font-size: 34rpx;
  font-weight: $font-weight-bold;
  letter-spacing: $letter-spacing-02;
  line-height: $line-height-body-relaxed;
}

.letter-stats {
  @include ds-font-sans;
  margin-top: 24rpx;
  color: $color-muted;
  font-size: 23rpx;
  letter-spacing: $letter-spacing-04;
  line-height: $line-height-tight;
  text-align: center;
}

.file-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding-bottom: 20rpx;
  border-bottom: 4rpx solid rgba($color-ink, 0.75);
}

.file-brand {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

.file-title {
  @include ds-font-serif;
  margin-top: 16rpx;
  color: $color-ink;
  font-size: $font-size-20;
  font-weight: $font-weight-black;
  line-height: $line-height-heading;
}

.stats-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 18rpx 4rpx;
  border-bottom: 2rpx dashed $color-line;
}

.stats-label {
  @include ds-font-sans;
  color: $color-muted;
  font-size: 23rpx;
  letter-spacing: $letter-spacing-12;
}

.stats-value {
  @include ds-font-serif;
  color: $color-ink;
  font-size: $font-size-15-5;
  font-weight: $font-weight-bold;
}

.file-quote {
  @include ds-font-serif;
  margin-top: 24rpx;
  color: $color-ink;
  font-size: $font-size-14-5;
  font-weight: $font-weight-bold;
  line-height: $line-height-body;
}

.card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 24rpx;
  padding-top: 20rpx;
  border-top: 2rpx dashed $color-line;
}

.footer-left {
  display: flex;
  align-items: center;
  gap: 14rpx;
}

.footer-copy {
  @include ds-font-sans;
  color: $color-muted;
  font-size: $font-size-11;
  line-height: $line-height-tight;
}

.is-letter .card-footer {
  margin-top: 32rpx;
}

.is-file .photo-strip {
  margin-top: 20rpx;
}
</style>

