<!-- 今日入口和最近一篇正式日记。 -->
<template>
  <view class="home-page" data-qa="page-home" :style="pageSafeAreaStyle">
    <view class="home-content" data-qa="page-content">
      <view class="caption-row">
        <text class="caption">TIEZI JOURNAL · 今天</text>
      </view>

      <view class="date-row">
        <view class="date-copy">
          <text class="date-title">{{ home.dateCN }}</text>
          <text class="date-hint">深夜练完了，来和铁子聊聊。</text>
        </view>
        <view v-if="!state" class="seal ds-num">
          {{ baselineMode ? '第 ' : '' }}{{ home.trainingStreak.days }} {{ home.trainingStreak.unitLabel }}
        </view>
      </view>

      <view
        v-if="!homeFlags.hideStreakCard && state !== 'error'"
        class="streak-card"
        data-qa="home-streak-card"
      >
        <view class="streak-head">
          <text class="streak-label">{{ home.trainingStreak.label }}</text>
          <text class="streak-note">{{ home.trainingStreak.note }}</text>
        </view>
        <view class="streak-value-row">
          <view class="streak-value">
            <text v-if="baselineMode" class="streak-prefix">第</text>
            <text class="streak-days ds-num">{{ home.trainingStreak.days }}</text>
            <text class="streak-unit">{{ home.trainingStreak.unitLabel }}</text>
          </view>
          <view class="streak-dots" :aria-label="baselineMode ? '本周训练' : '本周日记'">
            <view
              v-for="(filled, index) in home.trainingStreak.weekDots"
              :key="index"
              class="streak-dot"
              :class="filled ? 'filled' : 'empty'"
            />
          </view>
        </view>
      </view>

      <view
        v-if="homeFlags.stateHint"
        class="home-state-banner"
        data-qa="home-state-banner"
      >
        <text class="home-state-banner__copy">{{ homeFlags.stateHint }}</text>
        <view
          v-if="homeFlags.stateAction"
          class="home-state-banner__action"
          hover-class="card-press"
          hover-stay-time="120"
          @click="reload(true)"
        >
          <text>{{ homeFlags.stateAction }}</text>
        </view>
      </view>

      <view
        v-if="homeFlags.showRecentSkeleton"
        class="recent-card is-skeleton"
        data-qa="home-recent-skeleton"
      >
        <view class="home-skeleton home-skeleton--recent">
          <view class="home-skeleton__shimmer" />
        </view>
      </view>

      <view
        v-if="showRecentCard"
        class="recent-card"
        hover-class="card-press"
        hover-stay-time="120"
        @click="openLatestEntry"
      >
        <text class="recent-caption">最近一篇 · {{ home.latestEntrySummary?.dateDisplay }}</text>
        <view class="recent-body">
          <image
            v-if="latestPhoto"
            class="recent-photo"
            :src="latestPhoto.thumbnailUrl"
            :alt="latestPhoto.altText"
            :style="{ transform: `rotate(${latestPhoto.rotationDeg}deg)` }"
            mode="aspectFill"
          />
          <view class="recent-copy">
            <text class="recent-title">{{ latestEntry?.title }}</text>
            <text v-if="latestEntry?.summary" class="recent-summary">{{ latestEntry.summary }}</text>
            <text class="recent-note">{{ home.latestEntrySummary?.coachNote }}</text>
          </view>
        </view>
        <text class="recent-link">翻开这一页 ›</text>
      </view>

      <view class="today-block">
        <view
          class="today-said"
          :data-qa="homeFlags.fixtureState === 'empty' ? 'home-state-empty' : undefined"
        >
          <view
            class="today-said__link"
            data-qa="home-talk-entry"
            hover-class="today-said__link--pressed"
            hover-stay-time="120"
            @click="openTalk"
          >
            <view class="today-said__ico today-said__ico--mic" aria-hidden="true" />
            <view class="today-said__talk">
              <text>跟我聊一聊</text>
              <view class="today-said__ink" aria-hidden="true" />
            </view>
          </view>
          <text class="today-said__text">，今天练了什么。</text>
        </view>
      </view>
    </view>

    <app-tab-bar current="home" :style="pageSafeAreaStyle" />
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { onLoad, onShow } from "@dcloudio/uni-app";
import { getPageSafeAreaStyle } from "@/utils/safe-area";
import { listJournalDocuments } from "@/data/journal-records";
import { useJournalMedia } from "@/pages/use-journal-media";
import { useJournalList } from "@/pages/use-journal-list";
import { isBaselineQuery, shouldShowRecentCard } from "./home-view";
import {
  resolveRouteQueryFromLoad,
  resolveRouteQueryFromShow,
  screenStateFromRouteQuery,
  type ScreenQueryState,
} from "@/pages/screen-query-state";
import {
  buildHomeViewForScreenState,
  screenQueryOverridesBaseline,
} from "./home-screen-state";
import { diaryRoute, talkRoute } from "@/utils/routes";

const pageSafeAreaStyle = getPageSafeAreaStyle();
const baselineMode = ref(false);
const screenState = ref<ScreenQueryState | null>(null);
const { state, reload } = useJournalList();

const homeBundle = computed(() =>
  buildHomeViewForScreenState({
    state: screenState.value ?? (baselineMode.value ? null : state.value),
    baseline:
      baselineMode.value && !screenQueryOverridesBaseline(screenState.value),
    entries: listJournalDocuments(),
  }),
);
const home = computed(() => homeBundle.value.view);
const homeFlags = computed(() => homeBundle.value.flags);

const showRecentCard = computed(() =>
  shouldShowRecentCard(
    home.value,
    homeFlags.value.showRecentSkeleton,
    homeFlags.value.hideRecentCard,
  ),
);

const { paths } = useJournalMedia(() => home.value.latestPhotoRef ? [home.value.latestPhotoRef] : []);
const latestPhoto = computed(() => {
  const ref = home.value.latestPhotoRef;
  if (ref && paths.value[ref]) return { thumbnailUrl: paths.value[ref], altText: "日记照片", rotationDeg: -2 };
  return home.value.latestEntrySummary?.thumbnailPhoto ?? null;
});

const latestEntry = computed(() => home.value.latestEntrySummary);

/** 应用开发期示例路由，正常页面依赖账号同步。 */
function applyHomeRouteQuery(query: Record<string, unknown>): void {
  screenState.value = import.meta.env.DEV ? screenStateFromRouteQuery(query) : null;
  if (query.baseline !== undefined) {
    baselineMode.value = import.meta.env.DEV && isBaselineQuery(query);
  } else if (screenState.value !== null) {
    baselineMode.value = false;
  }
}

onLoad((options) => {
  applyHomeRouteQuery(resolveRouteQueryFromLoad(options as Record<string, unknown>));
});

onShow(() => {
  applyHomeRouteQuery(resolveRouteQueryFromShow());
  if (!baselineMode.value && !screenState.value) void reload();
});

/** 打开当天的陪伴聊天。 */
function openTalk(): void {
  uni.navigateTo({ url: talkRoute("home") });
}

/** 保留首页返回路径和示例导航参数。 */
function openDiary(entryId: string): void {
  uni.navigateTo({
    url: diaryRoute(entryId, { source: "home", baseline: baselineMode.value }),
  });
}

/** 从封面跳到最近的正式篇章。 */
function openLatestEntry(): void {
  const entryId = home.value.latestEntrySummary?.id;
  if (!entryId) return;
  openDiary(entryId);
}
</script>

<style lang="scss" scoped>
@use "../../styles/tokens.scss" as *;
@use "../../styles/fonts.scss" as *;
@use "../../styles/animations.scss";

.home-page {
  background-color: $color-paper;
  background-image: url("../../assets/design-system/paper-noise.svg");
  background-repeat: repeat;
  background-size: 520rpx 520rpx;
  scrollbar-width: none;
  -ms-overflow-style: none;

  &::-webkit-scrollbar {
    display: none;
  }
  display: flex;
  min-height: 100vh;
  flex-direction: column;
  overflow-x: hidden;
  padding-top: calc(36rpx + var(--safe-area-inset-top, env(safe-area-inset-top)));
}

.home-content {
  display: flex;
  width: 100%;
  max-width: 750rpx;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  margin: 0 auto;
  padding: 0 40rpx calc(168rpx + var(--safe-area-inset-bottom, env(safe-area-inset-bottom)));
}

.caption-row,
.date-row,
.streak-head,
.streak-value-row,
.recent-body {
  display: flex;
}

.caption-row {
  min-height: 44rpx;
  align-items: center;
}

.caption {
  @include ds-font-sans;
  color: $color-accent;
  font-size: $font-size-11;
  font-weight: $font-weight-bold;
  letter-spacing: $letter-spacing-24;
}

.date-row {
  align-items: flex-start;
  justify-content: space-between;
  margin-top: 28rpx;
}

.date-copy {
  min-width: 0;
  flex: 1;
}

.date-title {
  display: block;
  color: $color-ink;
  font-size: $font-size-30;
  font-weight: $font-weight-black;
  letter-spacing: $letter-spacing-06;
  line-height: $line-height-tight;
}

.date-hint {
  @include ds-font-sans;
  display: block;
  margin-top: 12rpx;
  color: $color-muted;
  font-size: $font-size-13;
  line-height: $line-height-title;
}

.seal {
  flex-shrink: 0;
  margin-top: 8rpx;
  padding: 8rpx 18rpx;
  border: 3rpx solid $color-accent;
  border-radius: $radius-stamp;
  background: $color-paper;
  box-shadow: inset 0 0 0 2rpx $color-accent-stamp-inset;
  color: $color-accent;
  font-family: $font-family-serif;
  font-size: $font-size-14;
  font-weight: $font-weight-bold;
  letter-spacing: $letter-spacing-14;
  line-height: $line-height-stamp;
  transform: rotate(-4deg);
  white-space: nowrap;
}

.streak-card,
.recent-card {
  width: 100%;
  border-radius: $radius-card;
  background: $color-card;
  border: 2rpx solid $color-border-card;
}

.streak-card {
  margin-top: 28rpx;
  padding: 24rpx 28rpx;
}

.streak-head {
  align-items: baseline;
  justify-content: space-between;
}

.streak-label {
  @include ds-font-sans;
  color: $color-accent;
  font-size: $font-size-11;
  font-weight: $font-weight-bold;
  letter-spacing: $letter-spacing-24;
}

.streak-note {
  @include ds-font-sans;
  color: $color-muted;
  font-size: $font-size-11;
  letter-spacing: 0;
}

.streak-value-row {
  align-items: center;
  margin-top: 12rpx;
}

.streak-value {
  display: flex;
  align-items: baseline;
  gap: 16rpx;
}

.streak-prefix {
  color: $color-accent;
  font-family: $font-family-serif;
  font-size: $font-size-15;
  font-weight: $font-weight-bold;
  line-height: 1;
}

.streak-days {
  color: $color-accent;
  font-family: $font-family-serif;
  font-size: $font-size-32;
  font-weight: $font-weight-black;
  line-height: 1;
}

.streak-unit {
  color: $color-muted;
  font-family: $font-family-serif;
  font-size: $font-size-15;
}

.streak-dots {
  display: flex;
  align-items: center;
  gap: 8rpx;
  margin-left: auto;
}

.streak-dot {
  width: 14rpx;
  height: 14rpx;
  border-radius: $radius-pill;

  &.filled {
    background: $color-accent;
  }

  &.empty {
    border: 3rpx solid $color-accent;
    background: transparent;
  }
}

.recent-card {
  margin-top: 24rpx;
  padding: 28rpx;
}

.recent-caption {
  @include ds-font-sans;
  color: $color-muted;
  font-size: $font-size-11;
  font-weight: $font-weight-medium;
  letter-spacing: $letter-spacing-20;
}

.recent-body {
  align-items: flex-start;
  gap: 24rpx;
  margin-top: 20rpx;
}

.recent-photo {
  flex-shrink: 0;
  border: 6rpx solid $color-paper-white;
  border-radius: $radius-photo;
  background: $color-photo-backdrop;
  box-shadow: $shadow-photo-small;
  width: 128rpx;
  height: 128rpx;
}

.recent-copy {
  min-width: 0;
  flex: 1;
}

.recent-title,
.recent-summary,
.recent-note,
.recent-link {
  display: block;
}

.recent-title {
  color: $color-ink;
  font-size: $font-size-16;
  font-weight: $font-weight-bold;
  line-height: $line-height-heading;
}

.recent-summary {
  @include ds-font-sans;
  margin-top: 8rpx;
  color: $color-muted;
  font-size: $font-size-14;
  line-height: $line-height-body-tight;
}

.recent-note {
  @include ds-font-kai;
  margin-top: 12rpx;
  color: $color-accent;
  font-size: $font-size-14;
  line-height: $line-height-title;
}

.recent-link {
  @include ds-font-sans;
  margin-top: 20rpx;
  color: $color-accent;
  font-size: $font-size-11;
  font-weight: $font-weight-bold;
  letter-spacing: $letter-spacing-20;
  text-align: right;
}

.today-block {
  margin-top: 72rpx;
}

.today-said {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  padding: 0 4rpx;
  color: $color-ink;
}

.today-said__text,
.today-said__link {
  @include ds-font-kai;
  font-size: 36rpx;
  line-height: 1.85;
}

.today-said__text {
  color: $color-ink;
}

.today-said__link {
  display: inline-flex;
  align-items: baseline;
  gap: 8rpx;
  padding: 0 2rpx 2rpx;
  color: $color-accent;
}

.today-said__talk {
  position: relative;
  display: inline-block;
  padding-bottom: 2rpx;
}

.today-said__ico {
  flex-shrink: 0;
  width: 32rpx;
  height: 32rpx;
  align-self: center;
  pointer-events: none;
}

.today-said__ico--mic {
  background: url("./marks/mic-accent.svg") center / 32rpx 32rpx no-repeat;
}

.today-said__ink {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2rpx;
  background: currentColor;
  transform: scaleX(0.28);
  transform-origin: left center;
  animation: today-said-ink 2.6s ease-in-out infinite;
}

.today-said__link--pressed {
  color: $color-ink;

  .today-said__ico--mic {
    background-image: url("./marks/mic-ink.svg");
  }

  .today-said__ink {
    animation: none;
    transform: scaleX(1);
  }
}

@keyframes today-said-ink {
  0%,
  100% {
    transform: scaleX(0.28);
  }

  50% {
    transform: scaleX(0.72);
  }
}

.home-skeleton {
  position: relative;
  overflow: hidden;
  width: 100%;
  box-sizing: border-box;
  min-height: 120rpx;
  border-radius: 12rpx;
  background: rgba(181, 83, 42, 0.08);
}

.home-skeleton__shimmer {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: linear-gradient(
    90deg,
    transparent 0%,
    rgba(181, 83, 42, 0.1) 42%,
    rgba(181, 83, 42, 0.18) 50%,
    rgba(181, 83, 42, 0.1) 58%,
    transparent 100%
  );
  animation: tiezi-shimmer 2.2s ease-in-out infinite;
  pointer-events: none;
}

.recent-card.is-skeleton {
  padding: 28rpx;
}

.home-skeleton--recent {
  min-height: 168rpx;
}

.home-state-banner {
  margin-top: 16rpx;
  padding: 20rpx 24rpx;
  border-radius: $radius-control;
  background: rgba(251, 248, 241, 0.92);
}

.home-state-banner__copy {
  @include ds-font-sans;
  color: $color-ink;
  font-size: $font-size-13;
  line-height: $line-height-title;
}

.home-state-banner__action {
  margin-top: 12rpx;
  color: $color-accent;
  font-size: $font-size-13;
  font-weight: $font-weight-bold;
}

.card-press {
  transform: translateY(2rpx);
  opacity: 0.9;
}
</style>
