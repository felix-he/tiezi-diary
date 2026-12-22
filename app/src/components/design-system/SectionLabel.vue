<template>
  <view class="ds-section-label" :class="[`is-${tone}`, `has-${tracking}-tracking`]">
    <text class="ds-section-label__main">
      <slot>{{ text }}</slot>
    </text>
    <text v-if="hasRight" class="ds-section-label__right">
      <slot name="right">{{ rightText }}</slot>
    </text>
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
import { computed, useSlots } from "vue";

const props = withDefaults(
  defineProps<{
    text?: string;
    rightText?: string;
    tone?: "accent" | "muted" | "ink";
    tracking?: "normal" | "wide" | "wider";
  }>(),
  {
    text: "",
    rightText: "",
    tone: "accent",
    tracking: "wider",
  }
);

const slots = useSlots();
const hasRight = computed(() => Boolean(props.rightText || slots.right));
</script>

<style lang="scss" scoped>
@use "../../styles/design-system.scss" as *;

.ds-section-label {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: $space-source-16;
  box-sizing: border-box;
}

.ds-section-label__main,
.ds-section-label__right {
  @include ds-font-sans;
  font-size: $font-size-11;
  line-height: $line-height-tight;
  white-space: nowrap;
}

.ds-section-label__main {
  font-weight: $font-weight-bold;
}

.is-accent .ds-section-label__main {
  color: $color-accent;
}

.is-muted .ds-section-label__main,
.is-ink .ds-section-label__main {
  color: $color-muted;
}

.is-ink .ds-section-label__main {
  color: $color-ink;
}

.ds-section-label__right {
  color: $color-muted;
  font-weight: $font-weight-medium;
  letter-spacing: $letter-spacing-08;
}

.has-normal-tracking .ds-section-label__main {
  letter-spacing: normal;
}

.has-wide-tracking .ds-section-label__main {
  letter-spacing: $letter-spacing-20;
}

.has-wider-tracking .ds-section-label__main {
  letter-spacing: $letter-spacing-24;
}
</style>

