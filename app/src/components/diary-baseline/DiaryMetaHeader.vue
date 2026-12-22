<template>
  <view class="diary-meta-header" :data-mp-pin="componentPin ? '1' : undefined">
    <view class="diary-meta-header__title-row">
      <text class="diary-meta-header__title">{{ title }}</text>
      <view class="diary-meta-header__stamp">
        <StampBadge text="铁子 存" size="small" :rotate="-9" />
      </view>
    </view>
    <text class="diary-meta-header__meta">
      {{ dateDisplay }}<text v-if="sequenceNumber > 0"> · 第 {{ sequenceNumber }} 练</text>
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
import StampBadge from "@/components/design-system/StampBadge.vue";

withDefaults(
  defineProps<{
    componentPin?: boolean;
    dateDisplay: string;
    sequenceNumber: number;
    title: string;
  }>(),
  {
    componentPin: true,
  },
);
</script>

<style lang="scss" scoped>
@use "../../styles/tokens.scss" as *;
@use "../../styles/fonts.scss" as *;

.diary-meta-header {
  margin: $space-source-10 0 $space-source-14;
}

.diary-meta-header__title-row {
  display: flex;
  align-items: flex-start;
  gap: $space-source-10;
}

.diary-meta-header__title {
  @include ds-font-kai;
  min-width: 0;
  flex: 1;
  color: $color-ink;
  font-size: $font-size-24;
  font-weight: $font-weight-bold;
  line-height: $line-height-heading;
  overflow-wrap: anywhere;
}

.diary-meta-header__stamp {
  display: flex;
  flex-shrink: 0;
  margin-top: -$space-source-3;
}

.diary-meta-header__meta {
  @include ds-font-sans;
  display: block;
  margin-top: $space-source-6;
  color: $color-muted;
  font-size: $font-size-14;
  letter-spacing: $letter-spacing-06;
}
</style>
