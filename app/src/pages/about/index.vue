<template>
  <view class="page">
    <view class="hero">
      <tiezi-avatar mood="like" size="lg" />
      <text class="name">铁子日记</text>
      <text class="hint">你的 AI 健身陪伴，聊聊今天的训练，和铁子一起写日记</text>
    </view>

    <view class="list">
      <view class="item">
        <text>当前版本</text>
        <text class="meta">{{ version }}</text>
      </view>
      <view class="item" @click="toLegal('terms')">
        <text>用户协议</text>
        <text class="chev">›</text>
      </view>
      <view class="item" @click="toLegal('privacy')">
        <text>隐私政策</text>
        <text class="chev">›</text>
      </view>
    </view>

    <text class="copy">© 2026 铁子日记 · 自用验证版</text>
  </view>
</template>

<script setup lang="ts">
import { getAppVersion } from "@/config/version";
import { toLegal } from "@/utils/nav";

const version = getAppVersion();
</script>

<style lang="scss" scoped>
.page {
  min-height: 100vh;
  padding: 24rpx 36rpx 60rpx;
  background: #faf9f7;
}
.hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-bottom: 32rpx;
}
.name {
  margin-top: 16rpx;
  font-size: 36rpx;
  color: #23201c;
  font-weight: 650;
}
.hint {
  margin-top: 8rpx;
  font-size: 24rpx;
  color: #8a857d;
}
.list {
  margin-top: 12rpx;
  background: #fff;
  border-radius: 28rpx;
  overflow: hidden;
}
.item {
  display: flex;
  justify-content: space-between;
  padding: 32rpx 28rpx;
  border-bottom: 1rpx solid rgba(35, 32, 28, 0.05);
}
.item text {
  font-size: 28rpx;
  color: #23201c;
}
.meta {
  color: #8a857d !important;
}
.chev {
  color: #8a857d !important;
}
.item:last-child {
  border-bottom: none;
}
.copy {
  display: block;
  margin-top: 48rpx;
  text-align: center;
  font-size: 22rpx;
  color: #8a857d;
}
</style>
