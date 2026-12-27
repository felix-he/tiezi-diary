<!-- 展示原始聊天、在途回合和日记草稿。 -->
<template>
  <scroll-view
    class="thread" data-qa="talk-thread" scroll-y :scroll-top="scrollTop"
    :scroll-with-animation="false" :show-scrollbar="false"
  >
    <view class="thread-inner">
      <text v-if="empty" class="welcome">照片和话我都收着。想写成日记，跟我说一声。</text>
      <view v-for="item in messages" :key="item.id" class="turn" :class="item.role === 'user' ? 'mine' : 'iron'"
        @longpress="openMenu(item)">
        <view v-if="actions || item.hidden" class="turn-tools">
          <text v-if="item.hidden" class="who">已隐去</text>
          <view v-if="actions" class="more" data-qa="talk-message-more" aria-label="消息操作" @click.stop="openMenu(item)">···</view>
        </view>
        <view v-if="item.role === 'assistant'" data-qa="talk-iron-bubble">
          <text class="who">铁子</text>
          <TalkMarkdown :text="item.content" />
        </view>
        <view v-else data-qa="talk-user-turn">
          <text v-if="item.content" class="user-text">{{ item.content }}</text>
          <view v-if="item.photoRefs.length" class="prints">
            <TalkPhoto v-for="photo in item.photoRefs" :key="photo" :photo-ref="photo" />
          </view>

        </view>
      </view>
      <view v-if="pendingTurn && !accepted" class="turn mine" data-qa="talk-user-turn">
        <text v-if="pendingTurn.payload.content" class="user-text">{{ pendingTurn.payload.content }}</text>
        <view v-if="pendingTurn.photos.length" class="prints">
          <image v-for="photo in pendingTurn.photos" :key="photo.localPath" :src="photo.localPath" class="pending-photo" mode="aspectFill" />
        </view>
        <text class="who">{{ busy ? "发送中" : "等待重试" }}</text>
      </view>
      <view v-if="pendingTurn && busy" class="turn iron" data-qa="talk-iron-bubble">
        <text class="who">铁子</text>
        <TalkMarkdown v-if="reply" :text="reply" />
        <text v-else class="waiting" data-qa="talk-iron-waiting">在听…</text>
      </view>
      <slot />
    </view>
  </scroll-view>
</template>

<script lang="ts">
export default { options: { virtualHost: true } };
</script>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import type { JournalChatMessage } from "@/services/journal";
import type { TalkPending } from "./talk-storage";
import TalkMarkdown from "./TalkMarkdown.vue";
import TalkPhoto from "./TalkPhoto.vue";

const props = defineProps<{
  messages: JournalChatMessage[]; pending?: TalkPending; reply: string; busy: boolean;
  empty: boolean; actions: boolean; sourceExcluded?: boolean;
}>();
const emit = defineEmits<{
  (event: "more", item: JournalChatMessage): void;
}>();
const pendingTurn = computed(() => props.pending?.kind === "turn" ? props.pending : undefined);
const accepted = computed(() => props.messages.some((item) => item.operationId === pendingTurn.value?.payload.operationId));
const scrollTop = ref(0);

/** 仅在会话可操作时打开消息菜单。 */
function openMenu(item: JournalChatMessage): void {
  if (props.actions) emit("more", item);
}

/** 微信滚动位置需写入不同数值，追上新增的回复或草稿。 */
async function follow(): Promise<void> {
  await nextTick();
  scrollTop.value = scrollTop.value === 1000000 ? 1000001 : 1000000;
}

watch([() => props.messages.length, () => props.reply, pendingTurn], follow, { immediate: true });
</script>

<style scoped lang="scss">
@use "../../styles/design-system.scss" as *;

.thread { flex: 1; min-height: 0; margin-top: 12rpx; }
.thread-inner { display: flex; flex-direction: column; gap: 24rpx; padding: 20rpx 0 28rpx; }
.welcome { @include ds-font-kai; color: $color-muted; font-size: $font-size-15; line-height: $line-height-note; }
.turn { box-sizing: border-box; max-width: 92%; padding: 16rpx 24rpx; overflow-wrap: anywhere; }
.iron {
  align-self: flex-start;
  border: 2rpx solid rgba(181, 83, 42, 0.16);
  border-radius: $radius-stamp;
  background-color: rgba(181, 83, 42, 0.05);
}
.mine {
  align-self: flex-end;
  border: 2rpx solid $color-line;
  border-radius: 20rpx 20rpx 6rpx 20rpx;
  background: $color-card;
}
.user-text { @include ds-font-serif; display: block; width: 100%; box-sizing: border-box; text-align: left; color: $color-ink; font-size: $font-size-14-5; line-height: $line-height-note; white-space: pre-wrap; }
.who {
  @include ds-font-sans;
  display: block;
  color: $color-muted;
  font-size: $font-size-11;
}
.turn-tools { display: flex; justify-content: flex-end; align-items: center; gap: 8rpx; margin: -8rpx -14rpx -4rpx 0; }
.more { line-height: 1; padding: 6rpx 12rpx; color: $color-muted; font-size: $font-size-13; }
.waiting { @include ds-font-kai; color: $color-accent; font-size: $font-size-15; }
.prints { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 12rpx; margin-top: 10rpx; }
.pending-photo { width: 144rpx; height: 128rpx; border: 4rpx solid $color-paper-white; }
</style>
