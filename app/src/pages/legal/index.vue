<template>
  <view class="page">
    <text class="body">{{ body }}</text>
  </view>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import { isLegalKind, LEGAL_BODIES, LEGAL_TITLES } from "@/data/legal";

const body = ref("");

onLoad((q) => {
  const raw = String(q?.kind || "");
  const key = isLegalKind(raw) ? raw : "terms";
  body.value = LEGAL_BODIES[key];
  uni.setNavigationBarTitle({ title: LEGAL_TITLES[key] });
});
</script>

<style lang="scss" scoped>
.page {
  min-height: 100vh;
  padding: 32rpx 36rpx 80rpx;
  background: #faf9f7;
}
.body {
  display: block;
  font-size: 28rpx;
  line-height: 1.75;
  color: #23201c;
  white-space: pre-wrap;
}
</style>
