<template>
  <view class="diary-action-slot" :style="slotStyle">
    <button
      class="diary-action-button"
      :class="[`is-${variant}`, { 'is-disabled': disabled }]"
      :data-qa="`diary-action-${variant}`"
      :disabled="disabled"
      hover-class="diary-action-button--hover"
      hover-stay-time="120"
      @click="onClick"
    >
      <view v-if="icon" class="diary-action-button__icon" :class="`is-${icon}`" aria-hidden="true" />
      <text class="diary-action-button__label">{{ label }}</text>
    </button>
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
import type { CSSProperties } from "vue";
const props = withDefaults(
  defineProps<{
    componentPin?: boolean;
    label: string;
    icon?: "chat" | "share";
    variant?: "accent" | "ghost";
    flexGrow?: number;
    disabled?: boolean;
  }>(),
  {
    componentPin: true,
    variant: "accent",
    flexGrow: 1,
    disabled: false,
  },
);

const slotStyle: CSSProperties = {
  // 微信原生 button 在 width:0 时不会随 flex 变宽，点击区域会缩成边框。
  flex: `${props.flexGrow} 1 0%`,
  minWidth: "0",
  display: "flex",
};

const emit = defineEmits<{ click: [] }>();

function onClick(): void {
  if (props.disabled) return;
  emit("click");
}
</script>

<style lang="scss" scoped>
@use "../../styles/tokens.scss" as *;
@use "../../styles/fonts.scss" as *;

.diary-action-slot {
  box-sizing: border-box;
}

.diary-action-button {
  appearance: none;
  display: flex;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 84rpx;
  flex: 1;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 0 $space-source-4;
  overflow: visible;
  border: 0;
  border-radius: 999rpx;
  font-size: inherit;
  line-height: 1.2;
  text-align: center;
  white-space: nowrap;
  -webkit-appearance: none;
  transition:
    transform #{$duration-fast} ease,
    background-color #{$duration-fast} ease,
    border-color #{$duration-fast} ease,
    color #{$duration-fast} ease;

  &::after {
    display: none;
    border: 0;
  }

  &:focus-visible {
    outline: 3rpx solid rgba(181, 83, 42, 0.35);
    outline-offset: 3rpx;
  }
}

.diary-action-button__label {
  @include ds-font-serif;
  color: inherit;
  min-width: 0;
  font-size: $font-size-13;
  font-weight: $font-weight-semibold;
  letter-spacing: $letter-spacing-02;
  white-space: nowrap;
}

.diary-action-button__icon {
  position: relative;
  width: 27rpx;
  height: 24rpx;
  flex: 0 0 27rpx;
  margin-right: $space-source-4;
  color: currentColor;
}

.diary-action-button__icon.is-chat {
  width: 23rpx;
  height: 19rpx;
  flex-basis: 23rpx;
  border: 2rpx solid currentColor;
  border-radius: 7rpx;
}

.diary-action-button__icon.is-chat::after {
  position: absolute;
  bottom: -5rpx;
  left: 4rpx;
  width: 7rpx;
  height: 7rpx;
  border-left: 2rpx solid currentColor;
  transform: skewY(-35deg);
  content: "";
}

.diary-action-button__icon.is-share {
  box-sizing: border-box;
  width: 22rpx;
  height: 25rpx;
  flex-basis: 22rpx;
  border: 2rpx solid currentColor;
  border-radius: 3rpx;
}

.diary-action-button__icon.is-share::after {
  position: absolute;
  top: 6rpx;
  left: 4rpx;
  width: 10rpx;
  height: 2rpx;
  background: currentColor;
  box-shadow: 0 6rpx 0 currentColor;
  content: "";
}

.is-accent {
  color: $color-paper;
  background-color: $color-accent;
  border: 2rpx solid $color-accent-border;
}

.is-ghost {
  border: 0;
  justify-content: flex-start;
  color: $color-ink;
  background-color: transparent;
  border-color: $color-ink-line;
}

.diary-action-button--hover {
  transform: translateY(2rpx);

  &.is-accent {
    background-color: $color-accent-hover;
    border-color: $color-accent-hover-border;
  }

  &.is-ghost {
    color: $color-accent;
    background-color: $color-accent-soft;
    border-color: $color-accent;
  }
}

.diary-action-button.is-disabled {
  opacity: 0.45;
}
</style>
