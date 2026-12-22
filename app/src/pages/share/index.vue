<!-- 展示服务器按正式版本生成的分享图并提供用户主动导出。 -->
<template>
  <view class="share-page" data-qa="page-share" :style="pageSafeAreaStyle">
    <view class="share-content" data-qa="page-content">
      <view class="caption-row">
        <view
          class="back-hit"
          hover-class="back-press"
          hover-stay-time="120"
          @click="onBack"
        >
          <text class="back-copy">‹ 日记</text>
        </view>
        <text class="page-caption">分享卡</text>
      </view>

      <view class="template-tabs" role="tablist" aria-label="分享卡模板">
        <view
          v-for="option in templateOptions"
          :key="option.id"
          class="template-tab"
          :class="{ active: template === option.id }"
          role="tab"
          :aria-selected="template === option.id"
          hover-class="template-press"
          hover-stay-time="120"
          @click="selectTemplate(option.id)"
        >
          <text class="template-label">
            {{ template === option.id ? "✓ " : "" }}{{ option.label }}
          </text>
        </view>
      </view>

      <view
        v-if="shareFlags.bannerCopy"
        class="share-state-banner"
        data-qa="share-state-banner"
      >
        <text>{{ shareFlags.bannerCopy }}</text>
        <text v-if="shareFlags.bannerAction" class="share-state-banner__action">
          {{ shareFlags.bannerAction }}
        </text>
      </view>

      <text v-if="!savedEntry && !fixture" class="baseline-note" @click="reload">{{ loading ? "正在翻开这一页…" : failed ? "暂时没读到日记 · 重试" : "找不到已保存的日记" }}</text>
      <text v-if="savedEntry?.excluded" class="baseline-note">这版含隐去的来源，请修订后再分享。</text>
      <text v-if="previewError" class="baseline-note" @click="retryPreview">{{ previewError }}</text>

      <view
        v-if="shareFlags.showCardSkeleton || showShareCard || preview?.path || previewLoading"
        class="card-stage"
      >
        <view
          v-if="shareFlags.showCardSkeleton || previewLoading"
          class="share-card-skeleton"
          data-qa="share-state-loading"
        />
        <ShareCardBaseline
          v-else-if="showShareCard"
          v-bind="shareCardProps"
        />
        <image
          v-else-if="preview"
          class="share-preview"
          :style="previewImageStyle"
          :src="preview.path"
          mode="widthFix"
          alt="分享图片预览"
          @load="onPreviewImageLoad"
        />
      </view>

      <view v-if="preview || fixture" class="action-zone" :class="{ 'is-export-blocked': shareFlags.blockExport }">
        <view class="action-row">
          <view
            class="action-button save-button"
            :class="{ complete: mockAction === 'save' }"
            data-baseline-mock="save-image"
            hover-class="action-press"
            hover-stay-time="120"
            @click="saveImageToAlbum"
          >
            <text>{{ saveLabel }}</text>
          </view>
          <view
            class="action-button share-button"
            :class="{ complete: mockAction === 'share' }"
            data-baseline-mock="share-timeline"
            hover-class="action-press"
            hover-stay-time="120"
            @click="shareToTimeline"
          >
            <text>{{ shareLabel }}</text>
          </view>
        </view>
        <text v-if="fixture" class="baseline-note">竖版 3:4 · 两版内容一致 · 无水印无广告</text>
        <text v-else class="baseline-note">图片包含预览中的日记内容和照片，分享前请确认。</text>
      </view>
    </view>

    <app-tab-bar current="timeline" :style="pageSafeAreaStyle" />
  </view>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from "vue";
import { onHide, onLoad, onShow } from "@dcloudio/uni-app";
import { getPageSafeAreaStyle } from "@/utils/safe-area";
import AppTabBar from "@/components/app-tab-bar/app-tab-bar.vue";
import ShareCardBaseline from "@/components/share-card-baseline/ShareCardBaseline.vue";
import { selectShareCardVM, shareTemplateFromQuery } from "@/components/share-card-baseline/model";
import type { ShareTemplate } from "@/contracts";
import { ApiError } from "@/services/api";
import { shareJournalCardToTimeline } from "@/pages/share/share-timeline";
import { handleSaveToAlbumFailure, saveExportedImage } from "@/pages/share/save-to-album";
import { useDiaryEntry } from "@/pages/diary/use-diary-entry";
import { APP_ROUTES, diaryRoute } from "@/utils/routes";
import { bindShareSession, exportShareCard, type ShareCardRequest } from "@/services/share-card";
import { resolveRouteQueryFromLoad, screenStateFromRouteQuery } from "@/pages/screen-query-state";
import { shareScreenFixtureFlags, shouldShowShareCard } from "./share-screen-state";
import { MP_COMPONENT_PIN } from "@/utils/mp-component-pin";

const pageSafeAreaStyle = getPageSafeAreaStyle();
const template = ref<ShareTemplate>("letter");
const entryId = ref("");
const expectedRevision = ref(0);
const fixture = ref(false);
const screenState = ref<ReturnType<typeof screenStateFromRouteQuery>>(null);
const shareFlags = computed(() => shareScreenFixtureFlags(screenState.value));
const { entry: savedEntry, loading, failed, loadEntry } = useDiaryEntry(entryId);
const showShareCard = computed(() => fixture.value && shouldShowShareCard(shareFlags.value));
const shareCardProps = computed(() => ({ ...MP_COMPONENT_PIN, model: selectShareCardVM(template.value) }));
const templateOptions = [{ id: "letter", label: "暖纸信笺" }, { id: "file", label: "档案卡" }] as const;
const mockAction = ref<"save" | "share" | null>(null);
const action = ref<"save" | "share">();
const preview = shallowRef<{ path: string; target: ShareCardRequest; session: ReturnType<typeof bindShareSession> }>();
const previewLoading = ref(false);
const previewError = ref("");
const visible = ref(false);
const previewRequest = ref(0);
/** 内容区约 670rpx 宽；widthFix 在部分基础库下仍需按比例给出高度。 */
const previewAspect = ref(0);
const previewImageStyle = computed(() => (
  previewAspect.value ? { height: `${Math.round(670 * previewAspect.value)}rpx` } : {}
));
const target = computed<ShareCardRequest | undefined>(() => {
  const entry = savedEntry.value;
  if (!entry || entry.excluded || fixture.value) return;
  return { serverId: entry.id, revision: entry.revision, layout: template.value === "letter" ? "hero" : "strip" };
});

const saveLabel = computed(() => shareFlags.value.fixtureState ? shareFlags.value.saveLabel :
  action.value === "save" ? "保存中…" : mockAction.value === "save" ? "图片已保存" : "保存图片");
const shareLabel = computed(() => shareFlags.value.fixtureState ? shareFlags.value.shareLabel :
  action.value === "share" ? "准备分享…" : mockAction.value === "share" ? "已打开分享" : "分享到朋友圈");

onLoad((options) => {
  const query = resolveRouteQueryFromLoad(options as Record<string, unknown>);
  screenState.value = import.meta.env.DEV ? screenStateFromRouteQuery(query) : null;
  fixture.value = import.meta.env.DEV && (query.baseline === "1" || Boolean(screenState.value));
  template.value = shareTemplateFromQuery(query.template);
  entryId.value = typeof query.entryId === "string" ? query.entryId.trim() : "";
  expectedRevision.value = Number(query.revision) || 0;
});

onShow(() => {
  visible.value = true;
  if (!fixture.value) void loadEntry();
});

onHide(() => { visible.value = false; });

watch([target, visible, previewRequest], async ([selected, shown], _, cleanup) => {
  let active = true;
  cleanup(() => { active = false; });
  preview.value = undefined;
  previewAspect.value = 0;
  previewError.value = "";
  previewLoading.value = false;
  mockAction.value = null;
  if (!selected || !shown) return;
  if (expectedRevision.value && expectedRevision.value !== selected.revision) {
    previewError.value = "日记已更新 · 点击预览新版";
    return;
  }
  const session = bindShareSession();
  previewLoading.value = true;
  try {
    const path = await exportShareCard(selected, session, (path) => path);
    if (active && session.active()) preview.value = { path, target: selected, session };
  } catch (error) {
    if (!active || !session.active()) return;
    if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
      expectedRevision.value = selected.revision;
      await loadEntry();
      if (active) previewError.value = "日记已更新 · 点击预览新版";
    } else {
      previewError.value = "分享图片未生成 · 重试";
    }
  } finally {
    if (active) previewLoading.value = false;
  }
});

/** 重新同步当前账号和日记后准备预览。 */
function reload() { void loadEntry(true); }

/** 确认预览最新版本或重新申请同一版式的图片。 */
function retryPreview() {
  expectedRevision.value = target.value?.revision ?? 0;
  previewRequest.value++;
}

/** 切换布局只重绘同一篇、同一版本的截图。 */
function selectTemplate(next: ShareTemplate): void { template.value = next; }

/** 按下载图自身比例撑开预览高度，避免组件默认高度裁切。 */
function onPreviewImageLoad(event: Event): void {
  const detail = (event as Event & { detail?: { width?: number; height?: number } }).detail;
  const width = detail?.width ?? 0;
  const height = detail?.height ?? 0;
  if (width > 0 && height > 0) previewAspect.value = height / width;
}

/** 保存时重新下载经服务端核验的版本，交给本机相册。 */
async function saveImageToAlbum(): Promise<void> {
  const selected = target.value;
  const session = preview.value?.session;
  if (!selected || preview.value?.target !== selected || !session?.active() || action.value) return;
  action.value = "save";
  try {
    await exportShareCard(selected, session, saveExportedImage);
    if (session.active()) mockAction.value = "save";
  } catch (error) {
    if (!session.active()) return;
    if (error instanceof ApiError && (error.status === 409 || error.status === 404)) await showUpdatedVersion(selected);
    else handleSaveToAlbumFailure(error);
  } finally { action.value = undefined; }
}

/** 由用户主动打开微信图片分享菜单。 */
async function shareToTimeline(): Promise<void> {
  const selected = target.value;
  const session = preview.value?.session;
  if (!selected || preview.value?.target !== selected || !session?.active() || action.value) return;
  action.value = "share";
  try {
    const result = await shareJournalCardToTimeline(selected, session);
    if (!session.active()) return;
    if (result.kind === "stale") await showUpdatedVersion(selected);
    if (result.kind === "ok") mockAction.value = "share";
    if (result.kind === "fail") uni.showToast({ title: result.message, icon: "none" });
  } finally { action.value = undefined; }
}

/** 版本冲突时先让用户重新查看最新版的图片。 */
async function showUpdatedVersion(selected: ShareCardRequest): Promise<void> {
  expectedRevision.value = selected.revision;
  await loadEntry();
}

/** 恢复日记阅读页的返回路径。 */
function onBack(): void {
  uni.navigateBack({ fail: () => uni.reLaunch({
    url: savedEntry.value ? diaryRoute(entryId.value, { source: "share" }) : APP_ROUTES.timeline,
  }) });
}
</script>


<style lang="scss" scoped>
@use "../../styles/design-system.scss" as *;

.share-page {
  min-height: 100vh;
  padding-top: var(--safe-area-inset-top, env(safe-area-inset-top));
  padding-bottom: var(--safe-area-inset-bottom, env(safe-area-inset-bottom));
  background-color: $color-paper;
  background-image: url("../../assets/design-system/paper-noise.svg");
  background-repeat: repeat;
  background-size: 520rpx 520rpx;
}

.share-content {
  width: 100%;
  max-width: 750rpx;
  min-height: calc(
    100vh -
      var(--safe-area-inset-top, env(safe-area-inset-top)) -
      var(--safe-area-inset-bottom, env(safe-area-inset-bottom))
  );
  margin: 0 auto;
  padding: 36rpx 40rpx 144rpx;
}

.caption-row {
  display: flex;
  align-items: center;
  min-height: 44rpx;
  justify-content: flex-start;
  gap: 8rpx;
}

.page-caption {
  @include ds-font-sans;
  color: $color-accent;
  font-size: $font-size-11;
  font-weight: $font-weight-bold;
  letter-spacing: $letter-spacing-24;
  line-height: $line-height-tight;
}

.back-hit {
  display: flex;
  min-width: 112rpx;
  min-height: 88rpx;
  align-items: center;
  justify-content: flex-start;
  margin: -22rpx 0 -22rpx -12rpx;
}

.back-copy {
  @include ds-font-sans;
  color: $color-accent;
  font-size: $font-size-11;
  font-weight: $font-weight-medium;
  letter-spacing: $letter-spacing-06;
}

.template-tabs {
  display: flex;
  gap: 16rpx;
  margin-top: 24rpx;
}

.template-tab {
  @include ds-pressable;
  position: relative;
  display: flex;
  min-height: 60rpx;
  flex: 1;
  align-items: center;
  justify-content: center;
  border: 2rpx solid $color-border-muted;
  border-radius: $radius-photo;
  background: $color-card;
  color: $color-muted;

  &::after {
    position: absolute;
    top: -12rpx;
    right: 0;
    bottom: -12rpx;
    left: 0;
    content: "";
  }
}

.template-tab.active {
  border-color: $color-accent;
  background: $color-accent-soft;
  color: $color-accent;
}

.template-label {
  @include ds-font-serif;
  @include ds-tabular-nums;
  font-size: $font-size-13-5;
  font-weight: $font-weight-bold;
  letter-spacing: $letter-spacing-06;
}

.card-stage {
  margin-top: 28rpx;
}

.share-preview {
  display: block;
  width: 100%;
}

.action-zone {
  position: relative;
  bottom: 20rpx;
  padding-top: 32rpx;

  &.is-export-blocked .action-button {
    opacity: 0.45;
  }
}

.action-row {
  display: flex;
  gap: 20rpx;
}

.action-button {
  @include ds-font-serif;
  @include ds-pressable;
  display: flex;
  min-width: 0;
  min-height: 100rpx;
  align-items: center;
  justify-content: center;
  border-radius: 12rpx;
  font-size: $font-size-17;
  font-weight: $font-weight-bold;
  letter-spacing: $letter-spacing-08;
  text-align: center;
}

.save-button {
  flex: 1.3;
  border: 2rpx solid $color-accent-border;
  background: $color-accent;
  color: $color-paper;
}

.save-button.complete {
  border-color: $color-ink;
  background: $color-ink;
  color: $color-paper;
}

.share-button {
  flex: 1;
  border: 3rpx solid $color-ink-line;
  background: transparent;
  color: $color-ink;
  font-size: $font-size-15;
}

.share-button.complete {
  border-color: $color-ink;
  background: $color-ink-hover;
  color: $color-ink;
}

.share-state-banner {
  margin-bottom: 20rpx;
  padding: 20rpx 24rpx;
  border-radius: $radius-control;
  background: rgba(251, 248, 241, 0.95);
  color: $color-ink;
  font-size: $font-size-14;
}

.share-state-banner__action {
  display: block;
  margin-top: 8rpx;
  color: $color-accent;
  font-weight: $font-weight-bold;
}

.share-card-skeleton {
  width: 100%;
  min-height: 720rpx;
  border-radius: $radius-control;
  background: rgba(181, 83, 42, 0.1);
}

.baseline-note {
  @include ds-font-sans;
  display: block;
  margin-top: 16rpx;
  color: $color-muted;
  font-size: $font-size-11;
  line-height: $line-height-tight;
  text-align: center;
}

.back-press,
.template-press,
.action-press {
  opacity: 0.78;
}
</style>
