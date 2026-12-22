<template>
  <text
    class="ds-stamp-badge"
    :class="[`is-${size}`, `is-${tone}`, { 'is-filled': filled }]"
    :style="{ transform: `rotate(${rotate}deg)` }"
  >
    {{ text }}
  </text>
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
withDefaults(
  defineProps<{
    text: string;
    size?: "small" | "medium" | "large";
    tone?: "accent" | "neutral";
    filled?: boolean;
    rotate?: number;
  }>(),
  {
    size: "medium",
    tone: "accent",
    filled: false,
    rotate: -3,
  }
);
</script>

<style lang="scss" scoped>
@use "../../styles/design-system.scss" as *;

.ds-stamp-badge {
  @include ds-font-serif;
  @include ds-tabular-nums;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  border: 3rpx solid currentColor;
  border-radius: $radius-stamp;
  box-shadow: $shadow-stamp-inset;
  background-color: $color-paper;
  line-height: $line-height-stamp;
  letter-spacing: $letter-spacing-14;
  white-space: nowrap;
}

.is-small {
  padding: 4rpx 14rpx;
  font-size: $font-size-11;
}

.is-medium {
  padding: 8rpx 18rpx;
  font-size: $font-size-13;
}

.is-large {
  padding: 8rpx 18rpx;
  font-size: $font-size-14;
}

.is-accent {
  color: $color-accent;
}

.is-neutral {
  color: $color-muted;
  border-color: $color-border-strong;
  box-shadow: none;
}

.is-filled {
  background-color: $color-accent-stamp-fill;
}
</style>

