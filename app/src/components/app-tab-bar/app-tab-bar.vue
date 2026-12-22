<template>
  <view class="app-tab-bar" data-qa="app-tab-bar">
    <view
      v-for="tab in tabs"
      :key="tab.id"
      class="tab-item"
      :class="{ active: current === tab.id }"
      hover-class="tab-press"
      hover-stay-time="120"
      @click="goTab(tab.id)"
    >
      <view class="active-line" />
      <text class="tab-label">{{ tab.label }}</text>
      <view class="active-dot" />
    </view>
  </view>
</template>

<script setup lang="ts">
import { APP_ROUTES } from "@/utils/routes";
type AppTab = "home" | "timeline" | "progress";

const props = withDefaults(
  defineProps<{
    current?: AppTab;
  }>(),
  {
    current: "home",
  },
);

const tabs: ReadonlyArray<{ id: AppTab; label: string }> = [
  { id: "home", label: "今天" },
  { id: "timeline", label: "训练册" },
  { id: "progress", label: "我的" },
];

const routes: Record<AppTab, string> = {
  home: APP_ROUTES.home,
  timeline: APP_ROUTES.timeline,
  progress: APP_ROUTES.progress,
};


function goTab(id: AppTab): void {
  if (props.current === id && id === "home") return;
  uni.reLaunch({ url: routes[id] });
}
</script>

<style lang="scss" scoped>
@use "../../styles/tokens.scss" as *;
@use "../../styles/fonts.scss" as *;

.app-tab-bar {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 40;
  display: flex;
  min-height: 98rpx;
  padding: 0 20rpx var(--safe-area-inset-bottom, env(safe-area-inset-bottom));
  border-top: 2rpx solid $color-line;
  background: rgba(251, 248, 241, 0.9);
  box-shadow: $shadow-tab;
  backdrop-filter: blur(20rpx);
  -webkit-backdrop-filter: blur(20rpx);
}

.tab-item {
  cursor: pointer;
  user-select: none;
  transition: opacity #{$duration-fast} ease;

  &:focus-visible {
    outline: 3rpx solid rgba(181, 83, 42, 0.35);
    outline-offset: 3rpx;
  }
  position: relative;
  display: flex;
  min-width: 160rpx;
  min-height: 88rpx;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 22rpx 12rpx 24rpx;
}

.active-line {
  position: absolute;
  top: -2rpx;
  left: 50%;
  width: 52rpx;
  height: 4rpx;
  background: transparent;
  transform: translateX(-50%);
}

.tab-label {
  @include ds-font-serif;
  color: $color-muted;
  font-size: $font-size-13-5;
  font-weight: $font-weight-medium;
  letter-spacing: $letter-spacing-12;
  line-height: $line-height-tight;
}

.active-dot {
  width: 8rpx;
  height: 8rpx;
  margin-top: 8rpx;
  border-radius: $radius-pill;
  background: transparent;
}

.tab-item.active {
  .active-line,
  .active-dot {
    background: $color-accent;
  }

  .tab-label {
    color: $color-accent;
    font-weight: $font-weight-bold;
  }
}

.tab-press {
  opacity: 0.78;
}
</style>
