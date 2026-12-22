<template>
  <view
    class="timeline-entry"
    hover-class="is-pressed"
    hover-stay-time="120"
    @click="openEntry"
  >
    <view class="timeline-entry__dot" aria-hidden="true" />

    <PhotoPrint
      v-if="photoSrc && !photoFailed"
      class="timeline-entry__photo"
      :src="photoSrc"
      :alt="photoAlt"
      :rotate="photoRotation"
      width="152rpx"
      height="152rpx"
      matte="white"
      radius="photo"
      shadow
      @error="photoFailed = true"
    />
    <view v-else-if="photoSrc" class="timeline-entry__photo-missing" aria-label="照片暂缺">
      <text class="photo-missing-title">照片暂缺</text>
      <text class="photo-missing-note">这一页还在</text>
    </view>

    <view class="timeline-entry__content">
      <view class="timeline-entry__meta">
        <text class="timeline-entry__date ds-num">{{ dateDisplay }}</text>

        <text
          v-if="status.visible"
          class="today-chip"
          :class="{ 'is-filled': status.filled }"
        >
          {{ status.label }}
        </text>

        <StampBadge
          v-if="mark?.kind === 'seal'"
          class="entry-seal"
          :text="mark.label"
          size="small"
          tone="accent"
          :rotate="2"
        />
        <text v-else-if="mark?.kind === 'chip'" class="date-chip ds-num">
          {{ mark.label }}
        </text>
      </view>

      <text
        class="timeline-entry__title"
        :class="{ 'timeline-entry__title--standalone': !summary }"
      >{{ title }}</text>
      <text v-if="summary" class="timeline-entry__summary">{{ summary }}</text>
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
import { computed, ref } from "vue";
import PhotoPrint from "@/components/design-system/PhotoPrint.vue";
import StampBadge from "@/components/design-system/StampBadge.vue";
import {
  timelineEntryTarget,
  timelineMark,
  timelineTodayStatus,
  type TimelineTodayState,
} from "./model";

const props = withDefaults(
  defineProps<{
    id: string;
    dateDisplay: string;
    stamp: string;
    dateChip: string;
    title: string;
    summary: string;
    photoSrc?: string;
    photoAlt?: string;
    photoRotation?: number;
    todayState?: TimelineTodayState;
  }>(),
  {
    photoSrc: "",
    photoAlt: "",
    photoRotation: 0,
    todayState: "past",
  },
);

const photoFailed = ref(false);
const status = computed(() => timelineTodayStatus(props.todayState));
const mark = computed(() =>
  timelineMark(props.stamp, props.dateChip, props.todayState),
);

function openEntry(): void {
  uni.navigateTo({ url: timelineEntryTarget(props.id) });
}
</script>

<style lang="scss" scoped>
@use "../../styles/design-system.scss" as *;

.timeline-entry {
  @include ds-pressable;
  @include ds-focus-ring;
  position: relative;
  display: flex;
  min-height: 188rpx;
  align-items: flex-start;
  gap: 24rpx;
  padding: 18rpx 16rpx 18rpx 4rpx;
  border-radius: 20rpx;
}

.timeline-entry.is-pressed {
  background-color: $color-accent-soft-hover;
}

.timeline-entry__dot {
  position: absolute;
  top: 52rpx;
  left: -34rpx;
  z-index: 2;
  width: 18rpx;
  height: 18rpx;
  border-radius: $radius-pill;
  background: $color-accent;
  box-shadow: 0 0 0 6rpx $color-paper;
}

.timeline-entry__photo,
.timeline-entry__photo-missing {
  width: 152rpx;
  height: 152rpx;
  flex-shrink: 0;
}

.timeline-entry__photo-missing {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 12rpx;
  border: 3rpx dashed $color-border-strong;
  border-radius: $radius-photo;
  background: $color-paper-white;
  box-shadow: $shadow-photo-small;
}

.photo-missing-title {
  color: $color-muted;
  font-size: $font-size-11;
  font-weight: $font-weight-bold;
  letter-spacing: $letter-spacing-08;
}

.photo-missing-note {
  @include ds-font-sans;
  margin-top: 8rpx;
  color: $color-placeholder;
  font-size: $font-size-11;
}

.timeline-entry__content {
  min-width: 0;
  flex: 1;
}

.timeline-entry__meta {
  display: flex;
  min-height: 44rpx;
  align-items: center;
  gap: 14rpx;
}

.timeline-entry__date {
  @include ds-font-sans;
  color: $color-muted;
  font-size: $font-size-11;
  font-weight: $font-weight-medium;
  letter-spacing: $letter-spacing-06;
  white-space: nowrap;
}

.today-chip,
.date-chip {
  display: inline-flex;
  min-height: 36rpx;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding: 2rpx 12rpx;
  border-radius: 8rpx;
  font-size: $font-size-11;
  line-height: $line-height-tight;
  white-space: nowrap;
}

.today-chip {
  @include ds-font-sans;
  border: 2rpx solid $color-accent;
  color: $color-accent;
  background-color: transparent;
}

.today-chip.is-filled {
  color: $color-paper;
  background-color: $color-accent;
}

.date-chip {
  @include ds-font-sans;
  border: 2rpx solid $color-border-strong;
  color: $color-muted;
  background-color: transparent;
}

.entry-seal {
  margin-left: -2rpx;
}

.timeline-entry__title {
  display: block;
  margin-top: 8rpx;
  overflow: hidden;
  color: $color-ink;
  font-size: $font-size-17;
  font-weight: $font-weight-bold;
  line-height: $line-height-title;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.timeline-entry__title--standalone {
  white-space: normal;
  overflow-wrap: anywhere;
}

.timeline-entry__summary {
  @include ds-font-sans;
  display: -webkit-box;
  margin-top: 6rpx;
  overflow: hidden;
  color: $color-muted;
  font-size: $font-size-14;
  line-height: $line-height-body-tight;
  text-overflow: ellipsis;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
</style>
