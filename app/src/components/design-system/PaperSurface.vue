<template>
  <view
    class="ds-paper-surface"
    :class="[
      `is-${variant}`,
      {
        'has-texture': texture,
        'has-screen-padding': padding === 'screen',
        'has-card-padding': padding === 'card',
      },
    ]"
  >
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
withDefaults(
  defineProps<{
    variant?: "paper" | "board" | "sheet" | "card" | "edit";
    texture?: boolean;
    padding?: "none" | "screen" | "card";
  }>(),
  {
    variant: "paper",
    texture: false,
    padding: "none",
  }
);
</script>

<style lang="scss" scoped>
@use "../../styles/design-system.scss" as *;

.ds-paper-surface {
  @include ds-paper-base;
  box-sizing: border-box;
}

.is-board {
  background-color: $color-paper-deep;
}

.is-sheet {
  background-color: $color-paper-white;
}

.is-card {
  background-color: $color-card;
  border: 2rpx solid $color-border-card;
  border-radius: $radius-card;
}

.is-edit {
  background-color: $color-paper-white;
  border: 3rpx dashed $color-accent;
  border-radius: 16rpx;
}

.has-screen-padding {
  padding: 36rpx 40rpx 144rpx;
}

.has-card-padding {
  padding: 24rpx 28rpx;
}

.is-board.has-texture {
  background-image:
    radial-gradient(
      2800rpx 1400rpx at 50% -240rpx,
      rgba(181, 83, 42, 0.05),
      transparent 65%
    ),
    linear-gradient(
      rgba(251, 248, 241, 0) 70%,
      rgba(220, 210, 188, 0.55)
    ),
    url("../../assets/design-system/paper-noise.svg");
  background-size: auto, auto, 520rpx 520rpx;
  background-repeat: no-repeat, no-repeat, repeat;
}

.is-paper.has-texture,
.is-sheet.has-texture {
  background-image: url("../../assets/design-system/paper-noise.svg");
  background-size: 520rpx 520rpx;
  background-repeat: repeat;
}
</style>

