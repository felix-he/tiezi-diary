<!-- 当前正式日记的 Markdown 阅读页。 -->
<template>
  <view class="diary-page" data-qa="page-diary" :style="pageSafeAreaStyle">
    <view class="diary-content" data-qa="page-content">
      <view class="diary-caption-row">
        <view class="diary-caption-link" hover-class="diary-caption-link--hover" @click="backToSource">
          <text>{{ captionBackLabel }}</text>
        </view>
      </view>

      <template v-if="fixture">
        <DiaryMetaHeader v-bind="headerProps" />
        <text v-for="(paragraph, index) in E14_DIARY_VM.entry.bodyParagraphs" :key="index" class="diary-body">
          {{ paragraph }}
        </text>
        <DiaryPhotoStack v-bind="fixturePhotos" />
      </template>
      <template v-else-if="entry">
        <view class="diary-title-row">
          <DiaryMetaHeader v-bind="headerProps" />
          <view class="diary-more" aria-label="更多日记操作" @click="openMoreMenu" />
        </view>
        <text v-if="entry.excluded" class="diary-loading-hint">这版含隐去的来源，可在这里回看。修订后可生成分享卡。</text>
        <view v-if="text.body" class="diary-markdown"><TalkMarkdown :text="text.body" /></view>
        <view v-if="entry.photoRefs.length" class="diary-media">
          <PhotoPrint v-for="photo in photos" :key="photo.ref" :src="photo.path" alt="日记照片"
            :rotate="diaryPhotoDisplayRotateDeg(photo.index)" width="100%" height="auto" radius="none" />
          <text v-if="photoFailed" class="diary-loading-hint" @click="reloadEntry">部分照片暂未加载 · 重试</text>
        </view>
        <view class="diary-actions" data-qa="diary-action-row">
          <DiaryActionButton label="回聊天补充" icon="chat" variant="ghost" :flex-grow="1" @click="returnToTalk" />
          <DiaryActionButton label="生成分享卡" icon="share" variant="accent" :flex-grow="1" :disabled="entry.excluded" @click="openShare" />
        </view>
      </template>
      <view v-else-if="loading" class="diary-loading-hint" data-qa="diary-state-loading">正在翻开这一页…</view>
      <view v-else-if="failed" class="diary-empty-body" data-qa="diary-state-error">
        <text>暂时没翻开这一页</text>
        <text class="diary-error__action" @click="reloadEntry">重试</text>
      </view>
      <view v-else class="diary-empty-body" data-qa="diary-state-empty">
        <text>没找到这一页</text>
        <text class="diary-error__action" @click="goTimeline">返回训练册</text>
      </view>
    </view>
    <app-tab-bar :current="activeTab" :style="pageSafeAreaStyle" />
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { onLoad, onShow } from "@dcloudio/uni-app";
import DiaryActionButton from "@/components/diary-baseline/DiaryActionButton.vue";
import DiaryMetaHeader from "@/components/diary-baseline/DiaryMetaHeader.vue";
import DiaryPhotoStack from "@/components/diary-baseline/DiaryPhotoStack.vue";
import PhotoPrint from "@/components/design-system/PhotoPrint.vue";
import { diaryPhotoDisplayRotateDeg } from "@/components/diary-baseline/diary-photo-tilt";
import TalkMarkdown from "./TalkMarkdown.vue";
import { E14_DIARY_VM } from "@/fixtures";
import { dateFacts } from "@/data/training-flow";
import { parseDate } from "@/domain/date";
import { journalText } from "@/domain/journal-view";
import { useJournalMedia } from "@/pages/use-journal-media";
import { forgetJournalDocument } from "@/data/journal-records";
import { currentAccount } from "@/data/store";
import { ApiError, getToken } from "@/services/api";
import { changeJournal } from "@/services/journal";
import { useDiaryEntry } from "./use-diary-entry";
import { MP_COMPONENT_PIN } from "@/utils/mp-component-pin";
import { getPageSafeAreaStyle } from "@/utils/safe-area";
import {
  APP_ROUTES, appendRouteQuery, diaryActiveTab, diaryBackLabel, diaryReturnRoute,
  normalizeDiarySource, type DiarySource,
} from "@/utils/routes";
import { resolveRouteQueryFromLoad } from "@/pages/screen-query-state";

const pageSafeAreaStyle = getPageSafeAreaStyle();
const entryId = ref("");
const source = ref<DiarySource>("unknown");
const fixture = ref(false);
const deleting = ref(false);
const { entry, loading, failed, loadEntry } = useDiaryEntry(entryId);
const text = computed(() => entry.value ? journalText(entry.value) : { title: "", body: "", summary: "" });
const { paths, failed: photoFailed } = useJournalMedia(() => entry.value?.photoRefs ?? []);
const photos = computed(() => (entry.value?.photoRefs ?? []).flatMap((ref, index) => paths.value[ref] ? [{ ref, index, path: paths.value[ref] }] : []));
const activeTab = computed(() => diaryActiveTab(source.value));
const captionBackLabel = computed(() => source.value === "talk" ? "‹ 聊天" : diaryBackLabel(source.value));
const headerProps = computed(() => ({
  ...MP_COMPONENT_PIN,
  dateDisplay: fixture.value ? E14_DIARY_VM.entry.dateDisplay : entry.value ? dateFacts(parseDate(entry.value.threadId)).dateDisplay : "",
  sequenceNumber: fixture.value ? E14_DIARY_VM.entry.sequenceNumber : 0,
  title: fixture.value ? E14_DIARY_VM.entry.title : text.value.title,
}));
const fixturePhotos = { ...MP_COMPONENT_PIN, photos: E14_DIARY_VM.photos };

onLoad((options) => {
  const query = resolveRouteQueryFromLoad(options as Record<string, unknown>);
  entryId.value = typeof query.entryId === "string" ? query.entryId.trim() : "";
  source.value = normalizeDiarySource(query.from);
  fixture.value = import.meta.env.DEV && query.baseline === "1" &&
    (!entryId.value || entryId.value === E14_DIARY_VM.entry.id);
});
onShow(() => {
  if (fixture.value) return;
  void loadEntry();
});

/** 重读当前版本并重新申请私有照片。 */
function reloadEntry(): void {
  void loadEntry(true);
}

/** 打开当前日记可用的更多操作，不包含聊天或记忆删除。 */
function openMoreMenu(): void {
  if (!entry.value || !getToken() || deleting.value) return;
  uni.showActionSheet({ itemList: ["删除日记"], success: ({ tapIndex }) => {
    if (tapIndex === 0) void deleteEntry();
  } });
}

/** 先明确影响范围，确认后以显示的修订号删除当前正式日记。 */
async function deleteEntry(): Promise<void> {
  const current = entry.value;
  const account = currentAccount();
  const token = getToken();
  if (!current || current.excluded || !token || deleting.value) return;
  deleting.value = true;
  try {
    const accepted = await new Promise<boolean>((resolve) => uni.showModal({
      title: "删除这篇日记？",
      content: "将删除这篇正式日记及其正文和当前附件。原始聊天、聊天照片和长期记忆不受影响。",
      confirmText: "删除",
      confirmColor: "#b5532a",
      success: (result) => resolve(result.confirm),
      fail: () => resolve(false),
    }));
    if (!accepted || currentAccount() !== account || getToken() !== token || entry.value?.revision !== current.revision) return;
    await changeJournal(`documents/${current.id}?expectedRevision=${current.revision}`, "DELETE");
    if (currentAccount() !== account || getToken() !== token) return;
    forgetJournalDocument(current, account, token);
    goTimeline();
  } catch (error) {
    if (currentAccount() !== account || getToken() !== token) return;
    if (error instanceof ApiError && (error.status === 404 || error.status === 409)) {
      await loadEntry();
      uni.showToast({ title: "日记已更新，请重新查看", icon: "none" });
      return;
    }
    uni.showToast({ title: "删除没完成，请重试", icon: "none" });
  } finally {
    deleting.value = false;
  }
}

/** 删除成功或没有这一页时回到训练册。 */
function goTimeline(): void {
  uni.reLaunch({ url: APP_ROUTES.timeline });
}

/** 返回打开日记前的页面。 */
function backToSource(): void {
  uni.navigateBack({ fail: () => uni.reLaunch({ url: diaryReturnRoute(source.value) }) });
}

/** 把用户看到的正式版本显式传入分享页。 */
function openShare(): void {
  if (entry.value && !entry.value.excluded) uni.navigateTo({
    url: appendRouteQuery(APP_ROUTES.share, { entryId: entryId.value, revision: entry.value.revision, template: "letter" }),
  });
}

/** 回到这篇日记对应的原始聊天日。 */
function returnToTalk(): void {
  if (!entry.value) return;
  const pages = getCurrentPages();
  if (source.value === "talk" && pages[pages.length - 2]?.route === "pages/diary/talk") {
    uni.navigateBack();
    return;
  }
  uni.navigateTo({ url: appendRouteQuery(APP_ROUTES.talk, {
    from: activeTab.value, day: entry.value.threadId,
  }) });
}
</script>

<style lang="scss" scoped>
@use "../../styles/tokens.scss" as *;
@use "../../styles/fonts.scss" as *;

.diary-page {
  display: flex;
  min-height: 100vh;
  flex-direction: column;
  overflow-x: hidden;
  padding-top: calc(36rpx + var(--safe-area-inset-top, env(safe-area-inset-top)));
  background-color: $color-paper;
  background-image: url("../../assets/design-system/paper-noise.svg");
  background-repeat: repeat;
  background-size: 520rpx 520rpx;
  scrollbar-width: none;
  -ms-overflow-style: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.diary-content {
  display: flex;
  width: 100%;
  max-width: 750rpx;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  margin: 0 auto;
  padding: 0 $space-source-18 calc(168rpx + var(--safe-area-inset-bottom, env(safe-area-inset-bottom)));
}

.diary-caption-row {
  display: flex;
  min-height: 44rpx;
  align-items: center;
  justify-content: flex-start;
}

.diary-caption-link {
  position: relative;
  display: flex;
  min-height: 88rpx;
  align-items: center;
  justify-content: flex-start;
  margin: -22rpx 0 -22rpx -12rpx;
  padding-left: $space-source-6;
  color: $color-accent;
  font-family: $font-family-sans;
  font-size: $font-size-15;
  letter-spacing: $letter-spacing-06;
}

.diary-caption-link::after {
  position: absolute;
  inset: -12rpx -16rpx;
  content: "";
}

.diary-caption-link--hover {
  opacity: 0.72;
}

.diary-empty-body {
  @include ds-font-sans;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: $space-source-6 $space-source-10;
  margin-top: $space-source-14;
  color: $color-muted;
  font-size: $font-size-15;
  line-height: $line-height-title;

  .diary-error__action {
    position: relative;

    &::after {
      position: absolute;
      inset: -22rpx -16rpx;
      content: "";
    }
  }
}

.diary-error__action {
  color: $color-accent;
  font-weight: $font-weight-bold;
  white-space: nowrap;
}

.diary-loading-hint {
  @include ds-font-sans;
  display: block;
  margin-top: $space-source-14;
  color: $color-muted;
  font-size: $font-size-12;
  line-height: $line-height-tight;
}

.diary-body {
  @include ds-font-kai;
  display: block;
  color: $color-ink;
  font-size: $font-size-17;
  line-height: $line-height-article;
  text-align: left;
}

.diary-body + .diary-body {
  margin-top: $space-source-8;
}

.diary-markdown {
  :deep(.md-line), :deep(.md-span), :deep(.md-mark) {
    color: $color-ink;
    font-size: $font-size-17;
    line-height: $line-height-article;
  }

  :deep(.md-h), :deep(.md-h .md-span) { font-weight: $font-weight-bold; }
}

.diary-title-row {
  display: flex;
  align-items: flex-start;
  gap: $space-source-8;
}

.diary-title-row :deep(.diary-meta-header) {
  min-width: 0;
  flex: 1;
}

.diary-more {
  width: 60rpx;
  height: 60rpx;
  flex-shrink: 0;
  margin-top: $space-source-6;
  background: url("./marks/more-muted.svg") center / 60rpx 60rpx no-repeat;
}

.diary-media {
  display: flex;
  flex-direction: column;
  gap: $space-source-24;
  margin: $space-source-16 $space-source-9 $space-source-14;
}

.diary-actions {
  display: flex;
  width: 100%;
  align-items: stretch;
  gap: $space-source-16;
  margin-top: $space-source-24;
  padding-top: $space-source-16;
  border-top: 2rpx solid $color-paper-edge;
}

</style>
