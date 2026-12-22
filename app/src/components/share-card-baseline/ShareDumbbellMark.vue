<template>
  <image
    class="share-dumbbell-mark"
    :src="dumbbellMarkUrl"
    alt="哑铃标记"
    mode="aspectFit"
    :style="{ width: `${size}rpx`, height: `${size * 0.6}rpx` }"
  />
</template>

<script setup lang="ts">
import dumbbellMarkUrl from "./dumbbell-mark.png";

withDefaults(defineProps<{ size?: number }>(), { size: 40 });
</script>

<style lang="scss" scoped>
.share-dumbbell-mark {
  display: block;
  flex-shrink: 0;
}
</style>
