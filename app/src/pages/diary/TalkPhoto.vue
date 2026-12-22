<!-- 以当前账号下载并预览私有聊天照片。 -->
<template>
  <view class="photo-print">
    <image v-if="src" :src="src" class="photo-image" mode="aspectFill" @click="preview" />
    <view v-else class="photo-image photo-status" @click="load">{{ failed ? "重试照片" : "照片载入中" }}</view>

  </view>
</template>

<script setup lang="ts">
import { onUnmounted, ref, watch } from "vue";
import { getToken } from "@/services/api";
import { downloadJournalFile } from "@/services/journal";

const props = defineProps<{ photoRef: string; }>();

const src = ref("");
const failed = ref(false);
let sequence = 0;

/** 地址只在当前图片组件内保存，忽略换号或卸载后的读取结果。 */
async function load(): Promise<void> {
  const run = ++sequence;
  const token = getToken();
  src.value = "";
  failed.value = false;
  try {
    const result = await downloadJournalFile("media/" + encodeURIComponent(props.photoRef));
    if (run === sequence && token === getToken()) src.value = result;
  } catch {
    if (run === sequence && token === getToken()) failed.value = true;
  }
}

/** 原图已通过鉴权，可以交给原生预览。 */
function preview(): void {
  if (src.value) uni.previewImage({ urls: [src.value] });
}

watch(() => props.photoRef, load, { immediate: true });
onUnmounted(() => { sequence++; });
</script>

<style scoped lang="scss">
@use "../../styles/design-system.scss" as *;

.photo-print { flex: 0 0 auto; width: 148rpx; }
.photo-image {
  display: block;
  box-sizing: border-box;
  width: 148rpx;
  height: 132rpx;
  border: 6rpx solid $color-paper-white;
  border-radius: 4rpx;
  background: $color-photo-backdrop;
  box-shadow: 0 4rpx 16rpx rgba(38, 34, 28, 0.14);
}
.photo-status {
  @include ds-font-sans;
  display: flex;
  align-items: center;
  justify-content: center;
  color: $color-muted;
  font-size: $font-size-11;
}

</style>
