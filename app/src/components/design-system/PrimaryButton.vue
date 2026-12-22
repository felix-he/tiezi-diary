<template>
  <button
    class="ds-primary-button"
    :class="[`is-${variant}`, `is-${size}`, { 'is-block': block, 'is-disabled': disabled }]"
    :disabled="disabled"
    hover-class="is-hover"
    @click="onClick"
  >
    <text class="ds-primary-button__label">
      <slot>{{ label }}</slot>
    </text>
  </button>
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
const props = withDefaults(
  defineProps<{
    label?: string;
    variant?: "accent" | "ghost" | "text";
    size?: "medium" | "large";
    block?: boolean;
    disabled?: boolean;
  }>(),
  {
    label: "",
    variant: "accent",
    size: "large",
    block: true,
    disabled: false,
  }
);

const emit = defineEmits<{ click: [] }>();

function onClick() {
  if (!props.disabled) emit("click");
}
</script>

<style lang="scss" scoped>
@use "../../styles/design-system.scss" as *;

.ds-primary-button {
  @include ds-reset-button;
  @include ds-pressable;
  @include ds-focus-ring;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  border-radius: $radius-control;
  line-height: 1;
}

.ds-primary-button.is-block {
  display: flex;
  width: 100%;
}

.is-large {
  min-height: 78rpx;
  padding: 26rpx 0;
}

.is-medium {
  min-height: 64rpx;
  padding: 18rpx 28rpx;
}

.ds-primary-button__label {
  @include ds-font-serif;
  font-weight: $font-weight-bold;
  letter-spacing: $letter-spacing-08;
  white-space: nowrap;
}

.is-large .ds-primary-button__label {
  font-size: $font-size-17;
}

.is-medium .ds-primary-button__label {
  font-size: $font-size-15;
}

.is-accent {
  color: $color-paper;
  background-color: $color-accent;
  border: 2rpx solid $color-accent-border;
}

.is-accent.is-hover {
  background-color: $color-accent-hover;
  border-color: $color-accent-hover-border;
}

.is-ghost {
  color: $color-ink;
  background-color: transparent;
  border: 3rpx solid $color-ink-line;
}

.is-ghost.is-hover {
  color: $color-accent;
  background-color: rgba(181, 83, 42, 0.06);
  border-color: $color-accent;
}

.is-text {
  min-height: 56rpx;
  padding: 8rpx 12rpx;
  color: $color-muted;
  background-color: transparent;
}

.ds-primary-button.is-disabled {
  opacity: 0.55;
}
</style>



