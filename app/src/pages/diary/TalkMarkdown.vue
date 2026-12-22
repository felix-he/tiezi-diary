<!-- 以原生小程序组件渲染聊天与日记中的 Markdown。 -->
<template>
  <view class="talk-md">
    <template v-for="(block, index) in blocks" :key="index">
      <text v-if="block.kind === 'p'" class="md-line">
        <text v-for="(span, si) in block.spans" :key="si" :class="spanClass(span)">{{ span.text }}</text>
      </text>
      <text v-else-if="block.kind === 'h'" class="md-line md-h">
        <text v-for="(span, si) in block.spans" :key="si" :class="spanClass(span)">{{ span.text }}</text>
      </text>
      <view v-else-if="block.kind === 'ul'" class="md-list">
        <view v-for="(item, ii) in block.items" :key="ii" class="md-li">
          <text class="md-mark">·</text>
          <text class="md-line">
            <text v-for="(span, si) in item" :key="si" :class="spanClass(span)">{{ span.text }}</text>
          </text>
        </view>
      </view>
      <view v-else-if="block.kind === 'ol'" class="md-list">
        <view v-for="(item, ii) in block.items" :key="ii" class="md-li">
          <text class="md-mark">{{ item.n }}.</text>
          <text class="md-line">
            <text v-for="(span, si) in item.spans" :key="si" :class="spanClass(span)">{{ span.text }}</text>
          </text>
        </view>
      </view>
      <text v-else class="md-pre">{{ block.text }}</text>
    </template>
  </view>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { parseTalkMarkdown, type TalkMdSpan } from "./talk-markdown";

const props = defineProps<{ text: string }>();
const blocks = computed(() => parseTalkMarkdown(props.text));

/** 保持 Markdown 粗体和代码样式与正文间距一致。 */
function spanClass(span: TalkMdSpan): string {
  if (span.code) return "md-span md-code";
  if (span.bold) return "md-span md-bold";
  return "md-span";
}
</script>

<style lang="scss" scoped>
@use "../../styles/design-system.scss" as *;

.talk-md {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  margin-top: 6rpx;
}

.md-line {
  @include ds-font-kai;
  color: $color-accent;
  font-size: $font-size-15;
  line-height: $line-height-note;
}

.md-h {
  font-size: $font-size-17;
}

.md-span {
  @include ds-font-kai;
  color: $color-accent;
  line-height: $line-height-note;
}

.md-h .md-span {
  font-size: $font-size-17;
}

.md-bold {
  font-weight: $font-weight-bold;
}

.md-code {
  @include ds-font-sans;
  padding: 0 6rpx;
  border-radius: 6rpx;
  background-color: rgba(181, 83, 42, 0.08);
  font-size: $font-size-13;
}

.md-list {
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}

.md-li {
  display: flex;
  align-items: flex-start;
  gap: 8rpx;
}

.md-mark {
  @include ds-font-kai;
  flex-shrink: 0;
  color: $color-accent;
  font-size: $font-size-15;
  line-height: $line-height-note;
}

.md-pre {
  @include ds-font-sans;
  display: block;
  padding: 8rpx 12rpx;
  border-radius: 8rpx;
  background-color: rgba(181, 83, 42, 0.08);
  color: $color-accent;
  font-size: $font-size-13;
  line-height: $line-height-note;
  white-space: pre-wrap;
}
</style>
