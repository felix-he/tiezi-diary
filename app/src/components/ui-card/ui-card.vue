<template>
  <view class="card" :class="{ 'is-flat': flat }">
    <slot />
  </view>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ flat?: boolean }>(), { flat: false });
</script>

<style lang="scss" scoped>
.card {
  background: #ffffff;
  border-radius: 28rpx;
  border: 1rpx solid rgba(35, 32, 28, 0.06);
  box-shadow: 0 8rpx 32rpx rgba(42, 59, 92, 0.06);
  padding: 28rpx;
}
.card.is-flat {
  box-shadow: none;
  background: #f2f1ed;
}
</style>
