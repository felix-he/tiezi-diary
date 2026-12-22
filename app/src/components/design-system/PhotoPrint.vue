<template>
  <view
    class="ds-photo-print"
    :class="[`is-${matte}`, `has-${radius}-radius`, { 'has-shadow': shadow }]"
    :style="frameStyle"
  >
    <image
      class="ds-photo-print__image"
      :class="{ 'is-auto-height': autoHeight }"
      :src="src"
      :alt="alt"
      :mode="autoHeight ? 'widthFix' : 'aspectFill'"
      @error="onError"
    />
    <text v-if="caption" class="ds-photo-print__caption">{{ caption }}</text>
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

const props = withDefaults(
  defineProps<{
    src: string;
    alt?: string;
    caption?: string;
    width?: string;
    height?: string;
    rotate?: number;
    matte?: "white" | "warm";
    radius?: "photo" | "card" | "none";
    shadow?: boolean;
  }>(),
  {
    alt: "",
    caption: "",
    width: "152rpx",
    height: "152rpx",
    rotate: 0,
    matte: "white",
    radius: "photo",
    shadow: true,
  }
);

const emit = defineEmits<{ error: [event: unknown] }>();

const autoHeight = computed(() => props.height === "auto");
const frameStyle = computed(() => ({
  width: props.width,
  height: props.height,
  transform: `rotate(${props.rotate}deg)`,
}));

function onError(event: unknown) {
  emit("error", event);
}
</script>

<style lang="scss" scoped>
@use "../../styles/design-system.scss" as *;

.ds-photo-print {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  box-sizing: border-box;
  overflow: hidden;
}

.ds-photo-print__image {
  display: block;
  flex: 1;
  width: 100%;
  min-height: 0;
  background-color: $color-photo-backdrop;

  &.is-auto-height {
    flex: none;
  }
}

.has-photo-radius {
  border-radius: $radius-photo;
}

.has-card-radius {
  border-radius: $radius-stamp;
}

.has-none-radius {
  border-radius: 0;
}

.is-white {
  padding: $photo-border-width;
  background-color: $color-paper-white;
}

.is-warm {
  padding: $photo-border-width;
  background-color: $color-paper-white;
  box-shadow: $shadow-photo-matting;
}

.has-shadow {
  box-shadow: $shadow-photo;
}

.ds-photo-print__caption {
  @include ds-font-sans;
  display: block;
  padding: 6rpx 8rpx 4rpx;
  color: $color-muted;
  font-size: $font-size-11;
  line-height: $line-height-tight;
  text-align: center;
}
</style>




