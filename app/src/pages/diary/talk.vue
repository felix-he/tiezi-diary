<!-- 铁子聊天、长期记忆与所见 Markdown 稿件的入口。 -->
<template>
  <view class="talk-page" data-qa="page-talk" :style="pageSafeAreaStyle">
    <view class="talk-shell">
      <view class="caption-row">
        <view class="back-hit" @click="backHome">{{ backLabel }}</view>
        <text class="caption">{{ archiveDate || "今天" }}</text>
      </view>
      <view class="who-row">
        <ShareDumbbellMark :size="42" />
        <text class="who-name">铁子</text>
        <view class="navigation">
          <view class="link" data-qa="talk-history" @click="panel === 'history' ? closePanel() : showHistory()">
            {{ panel === "history" ? "回聊天" : "聊天记录" }}
          </view>
          <view class="link" data-qa="talk-memory" @click="panel === 'memory' ? closePanel() : openMemories()">
            {{ panel === "memory" ? "回聊天" : "记忆" }}
          </view>
        </view>
      </view>

      <scroll-view v-if="panel === 'history'" scroll-y class="side-panel" data-qa="talk-history-panel">
        <view class="date-row">
          <view class="date-open" @click="selectDay('')">今天 · {{ today }}</view>
          <view class="date-delete" data-qa="talk-delete-thread" @click="confirmDeleteThread(today)">删除聊天</view>
        </view>
        <view v-for="date in dates" :key="date" class="date-row" :data-day="date">
          <view class="date-open" @click="selectDay(date)">{{ date }}</view>
          <view class="date-delete" data-qa="talk-delete-thread" @click="confirmDeleteThread(date)">删除聊天</view>
        </view>
        <text v-if="historyIssue" class="notice" @click="showHistory">{{ historyIssue }} · 重试</text>
        <text v-else-if="historyLoading" class="notice">正在读取聊天记录…</text>
        <text v-else-if="!dates.length" class="notice">还没有更早的聊天记录。</text>
      </scroll-view>
      <TalkMemories v-else-if="panel === 'memory'" :key="scope?.account" :source="memorySource" @cancel-source="memorySource = undefined" />
      <template v-else>
        <view v-if="archiveDate" class="return-row"><view class="link" @click="selectDay('')">回今天的聊天 ›</view></view>
        <text v-if="loading && !busy && !ready" class="notice">正在恢复聊天…</text>
        <TalkThread
          :key="threadKey" :messages="remote.messages" :pending="local.pending" :busy="busy" :reply="reply"
          :empty="ready && !remote.messages.length && !local.pending" :actions="ready && !locked && !sideBusy && !local.edit"
          :source-excluded="sourceExcluded" @more="messageMenu"
        >
          <view v-if="remote.draft || remote.document || local.edit" class="draft-card" data-qa="talk-draft">
            <view class="draft-header">
              <text class="draft-title">{{ remote.document && !remote.draft ? "已保存日记" : "日记草稿" }}</text>
              <view v-if="editable && !conflict" class="link" data-qa="talk-edit-draft" @click="editing = !editing">
                {{ editing ? "完成编辑" : remote.document && !remote.draft ? "再次编辑" : "编辑日记" }}
              </view>
            </view>
            <text v-if="sourceExcluded" class="notice" data-qa="talk-source-excluded">
              日记引用了已隐去的聊天，请在训练册中核对来源后再编辑。
            </text>
            <text v-else-if="conflict" class="notice" data-qa="talk-conflict">
              云端已有改动。选定要继续写的正文后再保存。
            </text>
            <view v-if="conflict && !sourceExcluded" class="conflict" data-qa="talk-conflict-details">
              <text class="notice">云端已有改动。选定要继续写的正文后再保存。</text>
              <text class="copy-label">云端正文</text>
              <TalkMarkdown v-if="latest" :text="latest.markdown" />
              <text v-else class="notice">云端稿件已删除。</text>
              <text class="copy-label">本机正文</text>
              <TalkMarkdown :text="working" />
              <view class="draft-actions">
                <view class="link" @click="resolveEdit(false)">用云端正文</view>
                <view class="link" @click="resolveEdit(true)">保留本机正文</view>
              </view>
            </view>
            <template v-else-if="editing && editable && !conflict">
              <input v-model="titleInput" class="draft-title-input" data-qa="talk-draft-title"
                maxlength="200" placeholder="日记标题（可选）" :disabled="locked" />
              <textarea v-model="markdownInput" class="draft-input" data-qa="talk-draft-input"
                :maxlength="TALK_MARKDOWN_MAX" :disabled="locked" />
            </template>
            <TalkMarkdown v-else-if="!conflict" :text="working" />
            <view v-if="latest?.photoRefs.length" class="draft-prints" data-qa="talk-draft-photos">
              <view v-for="photo in latest.photoRefs" :key="photo" class="draft-photo">
                <TalkPhoto :photo-ref="photo" />
                <view v-if="editing && editable && !conflict" class="link" data-qa="talk-remove-draft-photo"
                  @click="removeDraftPhoto(photo)">从日记移除</view>
              </view>
            </view>
            <view class="draft-actions">
              <view v-if="editing && editable && !conflict" class="link" data-qa="talk-sync-draft" @click="write('draft')">同步草稿</view>
              <view v-if="editable && !conflict && working.trim() && (local.edit || remote.draft)" class="link save-link" data-qa="talk-save-diary"
                @click="saveEditedDiary">保存当前版本</view>
            </view>
          </view>
          <view v-if="remote.document" class="link saved-link" data-qa="talk-diary-written" @click="viewSaved">
            已收进训练册 · 查看日记 ›
          </view>
        </TalkThread>

        <view v-if="issue || pageIssue || local.pending && !busy" class="status-row">
          <text class="notice">{{ pageIssue || issue || "有待处理的操作" }}</text>
          <view v-if="authNeeded || !local.pending" class="link" @click="retryConnection">{{ authNeeded ? "重新登录" : "重试读取" }}</view>
          <template v-else>
            <view class="link" data-qa="talk-retry" @click="retryTurn">重试</view>
            <view class="link" @click="recover">{{ local.pending.kind === "turn" ? "停止重试" : "回到稿件" }}</view>
          </template>
        </view>

        <view v-if="!archiveDate" class="composer-block" data-qa="talk-composer">
          <text v-if="quotaLine" class="notice quota-line" data-qa="talk-photo-quota">{{ quotaLine }}</text>
          <view v-if="local.photos.length" class="staging-prints">
            <view v-for="(photo, index) in local.photos" :key="photo.localPath" class="stage">
              <image class="stage-image" :src="photo.localPath" mode="aspectFill" />
              <view class="link stage-drop" @click="dropStaged(index)">拿掉</view>
            </view>
          </view>
          <view class="composer">
            <view class="add-photo" data-qa="talk-add-photo" aria-label="添加照片"
              :class="{ disabled: locked || sideBusy || local.photos.length >= photoCap }" @click="pick">
              <view class="photo-well">＋</view>
            </view>
            <view class="field">
              <input v-model="chatInput" class="field-input" data-qa="talk-input"
                placeholder="说点什么，或发张照片…" placeholder-class="field-placeholder"
                confirm-type="send" :maxlength="8000" :disabled="busy || !!local.pending"
                @confirm="submit" />
            </view>
            <view class="send-btn" data-qa="talk-send" :class="{ disabled: composeDisabled || !hasInput }"
              @click="submit">{{ busy ? "等铁子" : "送出" }}</view>
          </view>
        </view>
      </template>
    </view>
    <app-tab-bar :current="source === 'timeline' ? 'timeline' : 'home'" :style="pageSafeAreaStyle" />
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { onHide, onLoad, onShow, onUnload } from "@dcloudio/uni-app";
import ShareDumbbellMark from "@/components/share-card-baseline/ShareDumbbellMark.vue";
import { acceptJournalDocument, refreshJournalDocuments } from "@/data/journal-records";
import { currentAccount } from "@/data/store";
import { shanghaiDate } from "@/domain/date";
import { canSendPhotos, photoLimitUserMessage, photoQuotaLine, photoRemainingKnown, refreshPlanUsage } from "@/domain/quota";
import { changeJournal, getJournalThreads, isThreadId, type JournalChatMessage } from "@/services/journal";
import { diaryRoute, normalizeTalkSource, talkBackLabel, talkReturnRoute, type TalkSource } from "@/utils/routes";
import { getPageSafeAreaStyle } from "@/utils/safe-area";
import TalkMarkdown from "./TalkMarkdown.vue";
import TalkMemories from "./TalkMemories.vue";
import TalkPhoto from "./TalkPhoto.vue";
import TalkThread from "./TalkThread.vue";
import { useTalkSession } from "./talk-session";
import { talkSourceExcluded, TALK_MARKDOWN_MAX, TALK_MAX_PHOTOS } from "./talk-state";
import { archivedTalkDates, emptyTalkLocal, saveTalkSession, type TalkScope } from "./talk-storage";

const pageSafeAreaStyle = getPageSafeAreaStyle();
const source = ref<TalkSource>("unknown");
const today = ref(shanghaiDate());
const archiveDate = ref("");
const panel = ref<"history" | "memory">();
const dates = ref<string[]>([]);
const localScopes = ref<TalkScope[]>([]);
const historyIssue = ref("");
const historyLoading = ref(false);
const sideBusy = ref(false);
const pageIssue = ref("");
const memorySource = ref<JournalChatMessage>();
const photoRemaining = ref<number | null>(null);
const quotaLine = ref("");
let clock: ReturnType<typeof setInterval> | undefined;

const {
  scope, local, remote, ready, loading, busy, locked, editing, editable, latest, conflict, working, reply, issue, authNeeded,
  open, close, reconnect, refresh, guard, setInput, setMarkdown, setTitle, removeDiaryPhoto,
  pickPhotos, dropStaged, resolveEdit, retry, recoverPending, write, send,
} = useTalkSession(acceptJournalDocument);
const threadKey = computed(() => (scope.value?.account ?? "") + ":" + (scope.value?.date ?? ""));
const backLabel = computed(() => talkBackLabel(source.value));
const composeDisabled = computed(() => !ready.value || locked.value || conflict.value || authNeeded.value || sideBusy.value);
const hasInput = computed(() => Boolean(local.value.input.trim() || local.value.photos.length));
const photoCap = computed(() => Math.min(TALK_MAX_PHOTOS, photoRemaining.value ?? TALK_MAX_PHOTOS));
const chatInput = computed({ get: () => local.value.input, set: setInput });
const markdownInput = computed({ get: () => working.value, set: setMarkdown });
const titleInput = computed({
  get: () => local.value.edit?.title ?? latest.value?.title ?? "",
  set: setTitle,
});
const sourceExcluded = computed(() => talkSourceExcluded(remote.value, local.value.edit));

/** 日期跳转保留上一段会话的本机输入。 */
function selectDay(day: string): void {
  archiveDate.value = day === today.value ? "" : day;
  pageIssue.value = "";
  sideBusy.value = false;
  quotaLine.value = "";
  photoRemaining.value = null;
  closePanel();
  void open(archiveDate.value || today.value).then(updateQuota);
}

/** 上海日期变化后，默认会话进入新的一天。 */
function checkDay(): void {
  const date = shanghaiDate();
  const rolled = date !== today.value;
  today.value = date;
  if (scope.value && scope.value.account !== currentAccount()) selectDay(archiveDate.value);
  else if (rolled && !archiveDate.value) selectDay("");
}

/** 重试只读加载与登录，并清除上一项页面提示。 */
function retryConnection(): void {
  pageIssue.value = "";
  void reconnect().then(updateQuota);
}

/** 页面菜单包含服务端聊天日以及本机留有待处理操作的日期。 */
async function showHistory(): Promise<void> {
  panel.value = "history";
  const active = guard();
  historyIssue.value = "";
  historyLoading.value = true;
  dates.value = [];
  try {
    const localDates = archivedTalkDates(scope.value?.account ?? "", today.value);
    const activeDates = [...new Set([today.value, ...(scope.value?.date && scope.value.date !== today.value ? [scope.value.date] : [])])];
    localScopes.value = activeDates.map((date) => ({ account: scope.value?.account ?? "", date }));
    dates.value = localDates;
    const days = await getJournalThreads();
    if (active() && panel.value === "history") dates.value = [...new Set([...days, ...localDates])]
      .filter((day) => day !== today.value).sort().reverse();
  } catch {
    if (active()) historyIssue.value = "暂时读不到聊天记录";
  } finally {
    if (active()) historyLoading.value = false;
  }
}

/** 日期菜单只列出可安全清理的本机待发日期快照。 */
function deleteLocalThread(date: string): void {
  const target = localScopes.value.find((item) => item.account === scope.value?.account && item.date === date);
  if (!target) return;
  try {
    saveTalkSession(emptyTalkLocal(), target);
    dates.value = dates.value.filter((item) => item !== date);
    pageIssue.value = "";
  } catch {
    pageIssue.value = "本机待发内容无法删除，请重试";
  }
}

/** 按上海日期确认清除聊天与待发输入，已保存日记正文会保留。 */
function confirmDeleteThread(date: string): void {
  const active = guard();
  const hasPending = date === scope.value?.date && Boolean(local.value.input || local.value.photos.length || local.value.pending || local.value.edit) ||
    localScopes.value.some((item) => item.date === date && archivedTalkDates(item.account, today.value).includes(date));
  uni.showModal({
    title: "删除这一天的聊天？",
    content: "当天原始聊天和本机尚未发送、保存的内容会删除。已保存的日记正文及其版本保留。",
    confirmText: "删除聊天",
    success: async ({ confirm }) => {
      if (!confirm || !active() || sideBusy.value || busy.value || loading.value) return;
      sideBusy.value = true;
      try {
        await changeJournal("threads/" + date, "DELETE");
        if (!active()) return;
        deleteLocalThread(date);
        dates.value = dates.value.filter((item) => item !== date);
        await refreshJournalDocuments();
        if (date === scope.value?.date) await open(today.value);
        if (hasPending && !pageIssue.value) pageIssue.value = "当天未发送内容已清除";
      } catch (error) {
        if (active()) pageIssue.value = error instanceof Error ? error.message : "聊天暂时无法删除";
      } finally {
        if (active()) sideBusy.value = false;
      }
    },
  });
}

/** 删除配图后把范围仍关联的日记当前快照交由服务端去校验。 */
function removeDraftPhoto(photoRef: string): void {
  if (!editable.value || conflict.value) return;
  removeDiaryPhoto(photoRef);
}

/** 保存手工核对后的当前版本，不触发模型重写。 */
async function saveEditedDiary(): Promise<void> {
  await write("save");
  if (!local.value.pending && !issue.value) editing.value = false;
}

/** 从当前可见原话创建记忆，菜单入口直接展示已有记忆。 */
function openMemories(message?: JournalChatMessage): void {
  const source = message && remote.value.messages.find((item) => item.id === message.id);
  if (message && (!source || source.hidden || source.role !== "user")) return;
  memorySource.value = source;
  panel.value = "memory";
}

/** 返回会话后清除记忆编辑器的临时选中项。 */
function closePanel(): void {
  panel.value = undefined;
  memorySource.value = undefined;
}

/** 单条消息的操作集中在菜单，保留聊天阅读空间。 */
function messageMenu(message: JournalChatMessage): void {
  if (locked.value || sideBusy.value) return;
  const active = guard();
  const choices = [
    ...(message.role === "user" && !message.hidden ? [{ label: "记成长期记忆", run: () => openMemories(message) }] : []),
    { label: message.hidden ? "恢复参考这段聊天" : "隐去这段聊天", run: () => changeVisibility(message) },
    { label: "删除这条消息", run: () => removeMessage(message) },
    ...message.photoRefs.map((photo, index) => ({
      label: message.photoRefs.length === 1 ? "删除照片" : "删除第 " + (index + 1) + " 张照片",
      run: () => removePhoto(photo, message),
    })),
  ];
  uni.showActionSheet({ itemList: choices.map(({ label }) => label), success: ({ tapIndex }) => {
    if (active()) choices[tapIndex]?.run();
  } });
}
/** 永久撤下指定消息及其来源关联，保留正式日记正文。 */
function removeMessage(message: JournalChatMessage): void {
  const active = guard();
  uni.showModal({
    title: "删除这条消息？",
    content: "这条消息及关联的长期记忆会移除，引用它的日记草稿会清除。已保存的日记正文会保留。",
    confirmText: "删除",
    success: ({ confirm }) => {
      if (confirm && active()) void modifyChat("messages/" + message.id, "DELETE");
    },
  });
}
/** 说明删除的实际范围后，再删除账号下的原图与所有附件引用。 */
function removePhoto(photoRef: string, message: JournalChatMessage): void {
  const active = guard();
  const empty = !message.content.trim() && message.photoRefs.length === 1;
  uni.showModal({
    title: "删除这张照片？",
    content: "原图会从聊天、日记草稿和日记各版本的附件中移除，日记正文保留。" +
      (empty ? "这条只有照片的消息也会移除。" : ""),
    confirmText: "删除",
    success: ({ confirm }) => {
      if (confirm && active()) void modifyChat("media/" + encodeURIComponent(photoRef), "DELETE");
    },
  });
}

/** 隐去的消息仍可回看，用户可主动恢复其上下文用途。 */
function changeVisibility(message: JournalChatMessage): void {
  const active = guard();
  const hidden = !message.hidden;
  uni.showModal({
    title: hidden ? "以后不再使用这段聊天？" : "恢复使用这段聊天？",
    content: hidden
      ? "原聊天会保留。铁子之后会避开这条消息，关联记忆与引用它的草稿会移除。"
      : "铁子之后可以再次参考这条消息。",
    confirmText: hidden ? "隐去" : "恢复",
    success: ({ confirm }) => {
      if (confirm && active()) void modifyChat("messages/" + message.id + "/visibility", "PUT", { hidden });
    },
  });
}

/** 等待服务端确认范围修改，再以完整快照刷新聊天与稿件。 */
async function modifyChat(path: string, method: "DELETE" | "PUT", data?: Record<string, unknown>): Promise<void> {
  if (locked.value || sideBusy.value) return;
  const active = guard();
  sideBusy.value = true;
  pageIssue.value = "";
  try {
    await changeJournal(path, method, data);
    if (active()) await Promise.all([refresh(active), refreshJournalDocuments()]);
  } catch (error) {
    if (active()) pageIssue.value = error instanceof Error ? error.message : "操作失败，请重试";
  } finally {
    if (active()) sideBusy.value = false;
  }
}

/** 配额读取与服务端扣减走同一个账号和上海日期。 */
async function updateQuota(): Promise<void> {
  if (!ready.value) return;
  const active = guard();
  await refreshPlanUsage();
  if (!active()) return;
  photoRemaining.value = photoRemainingKnown();
  quotaLine.value = photoQuotaLine();
}

/** 保留图片选择和发送前的可用额度提示。 */
function notifyPhotoLimit(): void {
  const title = photoLimitUserMessage() || "今天的照片额度不足，可以继续发文字";
  uni.showToast({ title, icon: "none" });
}

/** 选照片前校对上海日期，避免在午夜写进昨天。 */
function pick(): void {
  checkDay();
  if (locked.value || sideBusy.value) return;
  if (!photoCap.value) { notifyPhotoLimit(); return; }
  void pickPhotos(photoCap.value);
}

/** 已发待重试的图片由服务端按原操作号重放，避免重复计费。 */
async function retryTurn(): Promise<void> {
  await retry();
  await updateQuota();
}

/** 首次送出前提示已知额度，最终由服务端决定是否接收。 */
async function submit(): Promise<void> {
  checkDay();
  if (composeDisabled.value) return;
  if (!canSendPhotos(local.value.photos.length)) { notifyPhotoLimit(); return; }
  await send();
  await updateQuota();
}
/** 停止重试前回读服务端，已保存的原话仍显示在聊天中。 */
function recover(): void {
  const active = guard();
  uni.showModal({
    title: "停止这次重试？",
    content: local.value.pending?.kind === "turn"
      ? "已送达的原话会保留。未送达的内容会回到输入框。"
      : "刷新云端版本并保留本机编辑。",
    confirmText: "继续",
    success: ({ confirm }) => { if (confirm && active()) void recoverPending(); },
  });
}

/** 阅读入口始终使用当天的本地日记 ID。 */
function viewSaved(): void {
  const document = remote.value.document;
  if (document) uni.navigateTo({ url: diaryRoute("d-" + document.threadId, { source: "talk", via: source.value }) });
}

/** 从跳转来源返回今天或训练册。 */
function backHome(): void {
  const fallback = talkReturnRoute(source.value);
  uni.navigateBack({ fail: () => uni.reLaunch({ url: fallback }) });
}

onLoad((options) => {
  source.value = normalizeTalkSource(options?.from);
  const day = options?.day;
  if (isThreadId(day) && day !== today.value) archiveDate.value = day;
});
onShow(() => {
  today.value = shanghaiDate();
  clearInterval(clock);
  clock = setInterval(checkDay, 1000);
  if (scope.value?.date !== (archiveDate.value || today.value) || scope.value.account !== currentAccount() || !locked.value) {
    void open(archiveDate.value || today.value).then(updateQuota);
  }
});
onHide(() => clearInterval(clock));
onUnload(() => { clearInterval(clock); close(); });
</script>

<style lang="scss" scoped>
@use "../../styles/design-system.scss" as *;

.talk-page {
  display: flex;
  box-sizing: border-box;
  height: 100vh;
  overflow: hidden;
  padding-top: calc(34rpx + var(--safe-area-inset-top, env(safe-area-inset-top)));
  background: $color-paper url("../../assets/design-system/paper-noise.svg") repeat;
  background-size: 520rpx 520rpx;
}
.talk-shell {
  display: flex;
  box-sizing: border-box;
  width: 100%;
  max-width: 750rpx;
  min-height: 0;
  flex-direction: column;
  margin: 0 auto;
  padding: 0 40rpx calc(116rpx + var(--safe-area-inset-bottom, env(safe-area-inset-bottom)));
}
.caption-row, .who-row, .draft-header, .composer, .status-row { display: flex; align-items: center; }
.caption-row { min-height: 44rpx; gap: 14rpx; }
.back-hit, .caption, .notice { @include ds-font-sans; font-size: $font-size-11; }
.back-hit { padding: 10rpx 12rpx 10rpx 0; color: $color-accent; }
.caption, .notice { color: $color-muted; }
.who-row { gap: 16rpx; min-height: 84rpx; border-bottom: 2rpx solid $color-line; }
.who-name, .draft-title { @include ds-font-serif; color: $color-ink; font-size: $font-size-17; font-weight: $font-weight-bold; }
.navigation, .draft-actions, .draft-prints, .staging-prints { display: flex; gap: 18rpx; flex-wrap: wrap; }
.navigation { margin-left: auto; }
.link { display: flex; align-items: center; min-height: 48rpx; color: $color-accent; font-size: $font-size-13; }
.side-panel { flex: 1; min-height: 0; }
.date-row { padding: 24rpx 4rpx; border-bottom: 2rpx solid $color-line; color: $color-ink; font-size: $font-size-15; }
.date-open { flex: 1; }
.date-delete { color: $color-muted; font-size: $font-size-11; }
.date-row { display: flex; align-items: center; gap: 16rpx; }
.return-row { display: flex; }
.notice { display: block; line-height: 1.5; }
.draft-card { padding: 20rpx; border: 2rpx solid $color-line; border-radius: 12rpx; background: $color-card; }
.draft-header { justify-content: space-between; gap: 12rpx; }
.draft-title { font-size: $font-size-15; }
.draft-title-input { box-sizing: border-box; width: 100%; margin-top: 16rpx; padding: 12rpx 4rpx; border-bottom: 2rpx solid $color-line; color: $color-ink; font-size: $font-size-15; }
.draft-input {
  box-sizing: border-box;
  width: 100%;
  height: 360rpx;
  margin: 16rpx 0;
  padding: 16rpx;
  border: 2rpx solid $color-line;
  background-color: $color-paper;
  color: $color-ink;
  font-family: $font-family-serif;
  font-size: $font-size-14-5;
  line-height: 1.5;
}
.draft-actions { justify-content: flex-end; padding-top: 12rpx; }
.draft-prints { padding: 16rpx 0; }
.draft-photo { display: flex; flex-direction: column; align-items: center; }
.copy-label { @include ds-font-serif; display: block; margin-top: 20rpx; color: $color-ink; font-size: $font-size-13; font-weight: bold; }
.save-link { font-weight: bold; }
.saved-link { align-self: flex-start; }
.status-row { gap: 16rpx; flex-wrap: wrap; padding: 6rpx 0; }
.quota-line { margin-bottom: 8rpx; }
.composer-block { flex-shrink: 0; padding-top: 12rpx; border-top: 2rpx solid $color-line; }
.composer { gap: 18rpx; }
.staging-prints { justify-content: flex-end; }
.stage-image { width: 112rpx; height: 96rpx; border: 6rpx solid $color-paper-white; box-shadow: 0 4rpx 12rpx rgba(38, 34, 28, 0.12); }
.stage-drop { justify-content: center; }
.add-photo {
  flex: 0 0 auto;
  width: 60rpx;
  height: 60rpx;
  padding: 6rpx;
  transform: rotate(-7deg);
  border-radius: 6rpx;
  background: $color-paper-white;
  box-shadow: 0 5rpx 12rpx rgba(38, 34, 28, 0.14);
}
.photo-well { display: flex; height: 100%; justify-content: center; align-items: center; color: $color-accent; background: $color-photo-backdrop; }
.field { flex: 1; min-width: 0; border-bottom: 2rpx solid $color-border-strong; }
.field-input { width: 100%; height: 60rpx; color: $color-ink; font-family: $font-family-serif; font-size: $font-size-15; }
.field-placeholder { color: $color-placeholder; }
.send-btn { flex: 0 0 auto; padding: 12rpx 24rpx; border-radius: 12rpx; background: $color-accent; color: $color-paper; font-size: $font-size-15; }
.disabled { opacity: 0.5; }
</style>
