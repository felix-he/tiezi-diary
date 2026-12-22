<template>
  <view class="avatar" :class="[`is-${mood}`, { 'is-sm': size === 'sm', 'is-lg': size === 'lg' }]">
    <view class="ring ring-a" />
    <view class="ring ring-b" />
    <view class="core">
      <view class="mark" />
      <view v-if="mood === 'thinking'" class="eye eye-l is-think" />
      <view v-if="mood === 'thinking'" class="eye eye-r is-think" />
      <view v-if="mood === 'like'" class="eye eye-l" />
      <view v-if="mood === 'like'" class="eye eye-r" />
      <view v-if="mood === 'like'" class="mouth is-like" />
      <view v-if="mood === 'happy'" class="eye eye-l is-happy" />
      <view v-if="mood === 'happy'" class="eye eye-r is-happy" />
      <view v-if="mood === 'happy'" class="mouth is-happy" />
    </view>
  </view>
</template>

<script setup lang="ts">
import type { TieziMood } from "@/seed/types";

withDefaults(
  defineProps<{
    mood?: TieziMood;
    size?: "sm" | "md" | "lg";
  }>(),
  { mood: "like", size: "md" }
);
</script>

<style lang="scss" scoped>
.avatar {
  position: relative;
  width: 88rpx;
  height: 88rpx;
  flex-shrink: 0;
}
.avatar.is-sm {
  width: 56rpx;
  height: 56rpx;
}
.avatar.is-lg {
  width: 128rpx;
  height: 128rpx;
}
.ring {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 2rpx solid rgba(217, 130, 75, 0.35);
}
.ring-a {
  animation: tiezi-pulse 2.4s ease-in-out infinite;
}
.ring-b {
  inset: 8rpx;
  border-color: rgba(51, 76, 110, 0.45);
  animation: tiezi-pulse 2.4s ease-in-out 0.6s infinite;
}
.core {
  position: absolute;
  inset: 16rpx;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #5a7399, #2A3B5C 62%);
  box-shadow: 0 0 24rpx rgba(217, 130, 75, 0.35), inset 0 -8rpx 16rpx rgba(0, 0, 0, 0.2);
}
.avatar.is-sm .core {
  inset: 10rpx;
}
.avatar.is-lg .core {
  inset: 22rpx;
}
.mark {
  position: absolute;
  left: 50%;
  top: 22%;
  width: 6rpx;
  height: 22%;
  background: rgba(250, 249, 247, 0.85);
  border-radius: 6rpx;
  transform: translateX(-50%);
}
.eye {
  position: absolute;
  top: 42%;
  width: 10rpx;
  height: 10rpx;
  background: #faf9f7;
  border-radius: 50%;
}
.eye-l {
  left: 28%;
}
.eye-r {
  right: 28%;
}
.eye.is-think {
  height: 4rpx;
  border-radius: 4rpx;
  top: 46%;
}
.eye.is-happy {
  height: 6rpx;
  border-radius: 8rpx 8rpx 2rpx 2rpx;
  background: transparent;
  border-top: 4rpx solid #faf9f7;
}
.mouth {
  position: absolute;
  left: 50%;
  bottom: 24%;
  width: 22rpx;
  height: 10rpx;
  border-bottom: 4rpx solid rgba(250, 249, 247, 0.9);
  border-radius: 0 0 12rpx 12rpx;
  transform: translateX(-50%);
}
.mouth.is-like {
  width: 16rpx;
  height: 6rpx;
  border-bottom-width: 3rpx;
}
.avatar.is-thinking .core {
  box-shadow: 0 0 28rpx rgba(51, 76, 110, 0.55), inset 0 -8rpx 16rpx rgba(0, 0, 0, 0.2);
}
.avatar.is-happy .core {
  box-shadow: 0 0 28rpx rgba(217, 130, 75, 0.5), inset 0 -8rpx 16rpx rgba(0, 0, 0, 0.2);
}

@keyframes tiezi-pulse {
  0%,
  100% {
    opacity: 0.4;
    transform: scale(1);
  }
  50% {
    opacity: 1;
    transform: scale(1.06);
  }
}
</style>
