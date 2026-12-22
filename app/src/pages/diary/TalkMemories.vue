<!-- 用户可核对、编辑和删除长期记忆，新增项绑定选中的原话。 -->
<template>
  <scroll-view class="memory-panel" scroll-y data-qa="talk-memories">
    <view class="panel-inner">
      <text v-if="issue" class="issue" @click="load">{{ issue }} · 重试</text>
      <text v-else-if="loading" class="helper">正在读取记忆…</text>
      <text v-else-if="!memories.length && !source" class="helper">还没有长期记忆。在聊天消息下点「记成长期记忆」即可添加。</text>
      <view v-if="source || selected" class="memory-editor" data-qa="talk-memory-editor">
        <text class="memory-title">{{ source ? "添加长期记忆" : "更正记忆" }}</text>
        <textarea v-model="content" class="memory-input" :maxlength="500" :disabled="saving" placeholder="写下想让铁子记住的内容" />
        <view class="actions">
          <view class="action" @click="cancel">取消</view>
          <view class="action" data-qa="talk-memory-save" @click="save">{{ saving ? "正在保存…" : "保存记忆" }}</view>
        </view>
      </view>
      <view v-for="memory in memories" :key="memory.id" class="memory-item">
        <text class="memory-copy">{{ memory.content }}</text>
        <text class="helper">关联原话 #{{ memory.sourceMessageId }}</text>
        <view class="actions">
          <view class="action" @click="edit(memory)">更正</view>
          <view class="action" data-qa="talk-memory-delete" @click="remove(memory)">删除</view>
        </view>
      </view>
    </view>
  </scroll-view>
</template>

<script setup lang="ts">
import { onUnmounted, ref, watch } from "vue";
import { getToken } from "@/services/api";
import { changeJournal, getJournalMemories, type JournalChatMessage, type JournalMemory } from "@/services/journal";

const props = defineProps<{ source?: JournalChatMessage }>();
const emit = defineEmits<{ (event: "cancel-source"): void }>();
const memories = ref<JournalMemory[]>([]);
const selected = ref<JournalMemory>();
const content = ref("");
const loading = ref(false);
const saving = ref(false);
const issue = ref("");
let mounted = true;

/** 用页面生命周期和令牌隔离账号之间迟到的读取。 */
function active(token: string): boolean {
  return mounted && token === getToken();
}

/** 服务端是可见记忆和来源的唯一事实来源。 */
async function load(): Promise<void> {
  if (loading.value) return;
  const token = getToken();
  loading.value = true;
  issue.value = "";
  try {
    const latest = await getJournalMemories();
    if (active(token)) memories.value = latest;
  } catch (error) {
    if (active(token)) issue.value = error instanceof Error ? error.message : "暂时读不到记忆";
  } finally {
    if (active(token)) loading.value = false;
  }
}

/** 在编辑器里更正所选记忆。 */
function edit(memory: JournalMemory): void {
  if (saving.value) return;
  emit("cancel-source");
  selected.value = memory;
  content.value = memory.content;
}

/** 关闭编辑动作。 */
function cancel(): void {
  if (saving.value) return;
  selected.value = undefined;
  emit("cancel-source");
}

/** 等待写入回执后重新读取列表，保存失败时保留本次编辑。 */
async function mutate(path: string, method: "POST" | "PUT" | "DELETE", data?: Record<string, unknown>): Promise<void> {
  if (loading.value || saving.value) return;
  const token = getToken();
  saving.value = true;
  issue.value = "";
  try {
    await changeJournal(path, method, data);
    if (!active(token)) return;
    selected.value = undefined;
    emit("cancel-source");
    await load();
  } catch (error) {
    if (active(token)) issue.value = error instanceof Error ? error.message : "记忆暂时无法更新";
  } finally {
    if (active(token)) saving.value = false;
  }
}

/** 新增需要用户选定一条原话，编辑沿用这条记忆的原始来源。 */
function save(): void {
  const text = content.value.trim();
  if (!text) return;
  if (props.source) void mutate("memories", "POST", { sourceMessageId: props.source.id, content: text });
  else if (selected.value) void mutate("memories/" + selected.value.id, "PUT", { content: text });
}

/** 删除前说明模型记忆与原始聊天的影响范围。 */
function remove(memory: JournalMemory): void {
  const token = getToken();
  uni.showModal({
    title: "删除这条长期记忆？",
    content: "铁子会忘掉这条记忆。原聊天和已写日记会保留。",
    confirmText: "删除",
    success: ({ confirm }) => { if (confirm && active(token)) void mutate("memories/" + memory.id, "DELETE"); },
  });
}

watch(() => props.source, (source) => {
  if (!source) return;
  selected.value = undefined;
  content.value = source.content.slice(0, 500);
}, { immediate: true });
onUnmounted(() => { mounted = false; });
void load();
</script>

<style scoped lang="scss">
@use "../../styles/design-system.scss" as *;

.memory-panel { flex: 1; min-height: 0; }
.panel-inner { padding: 20rpx 0; }
.memory-item, .memory-editor { padding: 24rpx 0; border-bottom: 2rpx solid $color-line; }
.memory-title, .memory-copy { @include ds-font-serif; display: block; color: $color-ink; font-size: $font-size-15; white-space: pre-wrap; }
.memory-input { box-sizing: border-box; width: 100%; height: 176rpx; margin-top: 12rpx; padding: 16rpx; background: $color-card; font-size: $font-size-14-5; }
.helper, .issue { @include ds-font-sans; display: block; padding-top: 10rpx; color: $color-muted; font-size: $font-size-11; }
.actions { display: flex; justify-content: flex-end; gap: 30rpx; }
.action, .issue { color: $color-accent; font-size: $font-size-13; }
.action { display: flex; align-items: center; min-height: 54rpx; }
</style>
