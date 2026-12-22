<template>
  <view class="timeline-month">
    <view class="timeline-month__heading">
      <StampBadge
        class="month-seal"
        :text="monthLabel"
        size="large"
        tone="accent"
        :rotate="rotate"
      />
      <text class="month-en ds-num">{{ monthEn }}</text>
    </view>

    <slot />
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
import StampBadge from "@/components/design-system/StampBadge.vue";

withDefaults(
  defineProps<{
    monthLabel: string;
    monthEn: string;
    rotate?: number;
  }>(),
  {
    rotate: -2,
  },
);
</script>

<style lang="scss" scoped>
@use "../../styles/design-system.scss" as *;

.timeline-month {
  position: relative;
}

.timeline-month + .timeline-month {
  margin-top: 36rpx;
}

.timeline-month__heading {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 18rpx;
  margin-bottom: 16rpx;
}

.month-seal {
  background-color: $color-paper;
}

.month-en {
  @include ds-font-sans;
  color: $color-muted;
  font-size: $font-size-11;
  font-weight: $font-weight-medium;
  letter-spacing: $letter-spacing-30;
}
</style>
