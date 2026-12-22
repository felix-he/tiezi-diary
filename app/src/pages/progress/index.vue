<!-- 展示可从已入册日记重建的进步指标和代笔偏好。 -->
<template>
  <view class="progress-page" data-qa="page-progress" :style="pageSafeAreaStyle">
    <view class="progress-content" data-qa="page-content">
      <view class="caption-row">
        <text class="caption">{{ progress.caption }}</text>
      </view>

      <view class="heading-row">
        <text class="page-title">{{ progress.title }}</text>
        <StampBadge
          class="progress-seal"
          :text="progress.seal"
          size="small"
          tone="accent"
          :rotate="-4"
        />
      </view>

      <view class="progress-caption-note">
        <text class="caption-right">{{ progress.captionRight }}</text>
      </view>

      <view
        v-if="progressFlags.stateBannerCopy"
        class="progress-state-banner"
        data-qa="progress-state-banner"
      >
        <text>{{ progressFlags.stateBannerCopy }}</text>
        <text
          v-if="progressFlags.stateBannerAction"
          class="progress-state-banner__action"
          @click="reload(true)"
        >
          {{ progressFlags.stateBannerAction }}
        </text>
      </view>

      <view class="metric-row" data-qa="progress-metrics">
        <view
          v-if="progressFlags.showMetricSkeleton"
          class="progress-metric-skeleton"
          data-qa="progress-state-loading"
        />
        <template v-else-if="state !== 'error' || screenState || baselineMode">
          <view v-for="metric in metrics" :key="metric.label" class="metric-card">
            <text class="metric-label">{{ metric.label }}</text>
            <view class="metric-value-row">
              <text v-if="metric.prefix" class="metric-prefix">{{ metric.prefix }}</text>
              <text class="metric-value">{{ metric.value }}</text>
              <text class="metric-unit">{{ metric.unit }}</text>
            </view>
          </view>
        </template>
      </view>

      <view v-if="state !== 'error' || screenState || baselineMode" class="chart-card" :class="{ 'is-skeleton': progressFlags.showChartSkeleton }">
        <view class="card-heading">
          <text class="card-label">{{ baselineMode || screenState ? '本周次数' : '本周日记' }}</text>
          <view
            v-if="progressFlags.fixtureState === 'empty'"
            class="card-note"
            data-qa="progress-state-empty"
          >
            <text>{{ progress.weeklyFrequencyLabel }}</text>
          </view>
          <text v-else-if="showWeeklyFrequencyNote" class="card-note">{{
            progress.weeklyFrequencyLabel
          }}</text>
        </view>
        <view v-if="progressFlags.showChartSkeleton" class="progress-chart-skeleton" />
        <view v-else class="week-chart">
          <view
            v-for="bar in progress.weeklyBars"
            :key="bar.dayLabel"
            class="week-bar-column"
          >
            <view
              class="week-bar"
              :class="{ active: bar.active }"
              :style="{ height: `${bar.heightSourcePx * 2}rpx` }"
            />
            <text class="chart-label">{{ bar.dayLabel }}</text>
          </view>
        </view>
      </view>

      <view
        v-if="state !== 'error' || screenState || baselineMode"
        class="chart-card capacity-card"
        :class="{ 'is-skeleton': progressFlags.showChartSkeleton }"
      >
        <view class="card-heading">
          <text class="card-label">{{ progress.capacityLabel }}</text>
          <text class="card-note">{{ progress.capacityNote }}</text>
        </view>
        <view v-if="progressFlags.showChartSkeleton" class="progress-chart-skeleton" />
        <view v-else class="capacity-chart" :class="{ 'has-labels': progress.capacityVolumes }">
          <view
            v-for="(bar, index) in progress.capacityBars"
            :key="bar.label"
            class="capacity-bar-column"
          >
            <text v-if="progress.capacityVolumes" class="chart-label">
              {{ capacityLabel(progress.capacityVolumes[index]) }}
            </text>
            <view
              v-if="!progress.capacityVolumes || progress.capacityVolumes[index] !== undefined"
              class="capacity-bar"
              :class="{ active: bar.active }"
              :style="{ height: `${bar.heightSourcePx * 2}rpx` }"
            />
            <text class="chart-label" :class="{ active: bar.active }">{{ bar.label }}</text>
          </view>
        </view>
      </view>

      <view class="pen-card">
        <view class="card-heading">
          <text class="card-label">{{ progress.penStyleLabel }}</text>
          <text class="card-note">{{ progress.penStyleNote }}</text>
        </view>
        <view class="pen-chips">
          <view
            v-for="style in progress.penStyles"
            :key="style.id"
            class="pen-chip"
            :class="{ active: selectedPenStyle === style.id }"
            hover-class="pen-chip-pressed"
            hover-stay-time="120"
            @click="selectPenStyle(style.id)"
          >
            <text>{{ style.label }}</text>
          </view>
        </view>
        <text class="sample-label">样例批注 · {{ selectedPen.label }}</text>
        <text class="sample-note">{{ selectedPen.note }}</text>
      </view>

      <view class="manifesto">
        <text class="version-label">{{ progress.versionLabel }}</text>
      </view>
    </view>

    <app-tab-bar current="progress" :style="pageSafeAreaStyle" />
  </view>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef } from "vue";
import { onLoad, onShow } from "@dcloudio/uni-app";
import { getPageSafeAreaStyle } from "@/utils/safe-area";
import StampBadge from "@/components/design-system/StampBadge.vue";
import type { PenStyle } from "@/contracts";
import { getProfile, currentAccount } from "@/data/store";
import { listJournalDocuments } from "@/data/journal-records";
import { patchPenStyle } from "@/services/preferences";
import { useJournalList } from "@/pages/use-journal-list";
import {
  resolveRouteQueryFromLoad,
  resolveRouteQueryFromShow,
  screenStateFromRouteQuery,
} from "@/pages/screen-query-state";
import {
  buildProgressViewModel,
  isBaselineQuery,
  normalizeProgressScreenState,
  progressFixtureFlags,
  shouldShowProgressWeeklyFrequencyNote,
  screenQueryOverridesBaseline,
} from "./progress-view";

const pageSafeAreaStyle = getPageSafeAreaStyle();
const baselineMode = ref(false);
const screenState = ref<ReturnType<typeof normalizeProgressScreenState>>(null);
const { state, reload } = useJournalList();
const viewState = computed(() => screenState.value ?? (baselineMode.value ? null : state.value));
const progressFlags = computed(() => progressFixtureFlags(viewState.value));
const showWeeklyFrequencyNote = computed(() =>
  shouldShowProgressWeeklyFrequencyNote(progressFlags.value),
);

const progress = computed(() =>
  buildProgressViewModel({
    baseline:
      baselineMode.value && !screenQueryOverridesBaseline(screenState.value),
    entries: listJournalDocuments(),
    penStyle: getProfile().penStyle,
    fixtureState: viewState.value,
  }),
);

const preview = shallowRef<{ account?: string; style: PenStyle }>();
const selectedPenStyle = computed(() => {
  const pending = preview.value;
  return pending && pending.account === currentAccount()
    ? pending.style : progress.value.defaultPenStyle;
});

/** 应用开发期的进步页示例状态。 */
function applyProgressRouteQuery(query: Record<string, unknown>): void {
  screenState.value = import.meta.env.DEV ? screenStateFromRouteQuery(query) : null;
  if (query.baseline !== undefined) {
    baselineMode.value = import.meta.env.DEV && isBaselineQuery(query);
  } else if (screenState.value !== null) {
    baselineMode.value = false;
  }
}

onLoad((options) => {
  applyProgressRouteQuery(resolveRouteQueryFromLoad(options as Record<string, unknown>));
});

onShow(() => {
  applyProgressRouteQuery(resolveRouteQueryFromShow());
  if (!baselineMode.value && !screenState.value) void reload();
});

const metrics = computed(() => [
  {
    label: "本周",
    prefix: baselineMode.value || screenState.value ? "第" : "",
    value: progress.value.weekCount,
    unit: baselineMode.value || screenState.value ? "练" : "篇",
  },
]);

const selectedPen = computed(
  () =>
    progress.value.penStyles.find((style) => style.id === selectedPenStyle.value) ??
    progress.value.penStyles[0],
);

/** 已确认的零容量也显示数值，缺失的周数据用横线占位。 */
function capacityLabel(volume: number | undefined): string {
  return volume === undefined ? "—" : `${Number(volume.toFixed(2))} kg`;
}

/** 同步确认代笔偏好，失败后恢复已确认选项。 */
async function selectPenStyle(id: PenStyle) {
  const selection = { account: currentAccount(), style: id };
  preview.value = selection;
  const ok = await patchPenStyle(id);
  if (preview.value !== selection) return;
  preview.value = undefined;
  if (!ok && selection.account === currentAccount()) {
    uni.showToast({ title: "风格还没同步上", icon: "none" });
  }
}
</script>

<style lang="scss" scoped>
@use "../../styles/design-system.scss" as *;

.progress-page {
  min-height: 100vh;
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

.progress-content {
  display: flex;
  width: 100%;
  max-width: 750rpx;
  min-height: calc(100vh - 36rpx - var(--safe-area-inset-top, env(safe-area-inset-top)));
  flex-direction: column;
  margin: 0 auto;
  padding: 0 40rpx calc(126rpx + var(--safe-area-inset-bottom, env(safe-area-inset-bottom)));
}

.caption-row,
.heading-row,
.card-heading,
.metric-value-row {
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
  white-space: nowrap;
}

.caption-right {
  @include ds-font-sans;
  color: $color-muted;
  font-size: $font-size-11;
  font-weight: $font-weight-medium;
  letter-spacing: $letter-spacing-20;
  white-space: nowrap;
}

.heading-row {
  align-items: flex-start;
  justify-content: space-between;
  gap: 24rpx;
  margin-top: 24rpx;
}

.progress-caption-note {
  margin-top: 8rpx;
}

.page-title {
  color: $color-ink;
  font-size: $font-size-24;
  font-weight: $font-weight-black;
  letter-spacing: $letter-spacing-04;
  line-height: $line-height-tight;
}

.progress-seal {
  flex-shrink: 0;
  margin-top: 8rpx;
}

.metric-row {
  display: flex;
  gap: 24rpx;
  margin-top: 27rpx;
}

.metric-card,
.chart-card,
.pen-card {
  border: 2rpx solid $color-border-card;
  border-radius: $radius-card;
  background-color: $color-card;
}

.metric-card {
  flex: 1;
  min-height: 174rpx;
  padding: 16rpx 28rpx 24rpx;
}

.metric-label,
.card-label {
  @include ds-font-sans;
  color: $color-accent;
  font-size: $font-size-11;
  font-weight: $font-weight-bold;
  letter-spacing: $letter-spacing-08;
  line-height: $line-height-tight;
}

.metric-value-row {
  align-items: baseline;
  gap: 10rpx;
  margin-top: 20rpx;
}

.metric-prefix {
  @include ds-font-serif;
  color: $color-accent;
  font-size: $font-size-14;
  font-weight: $font-weight-bold;
  line-height: 1;
}

.metric-value {
  @include ds-font-serif;
  @include ds-tabular-nums;
  color: $color-accent;
  font-size: $font-size-30;
  font-weight: $font-weight-black;
  line-height: 1;
}

.metric-unit {
  @include ds-font-serif;
  color: $color-muted;
  font-size: $font-size-14;
  line-height: 1;
}

.chart-card,
.pen-card {
  margin-top: 22rpx;
  padding: 24rpx 28rpx;
}

.capacity-card {
  margin-top: 22rpx;
  padding-bottom: 14rpx;
}

.pen-card {
  margin-top: 23rpx;
  padding-bottom: 16rpx;
}

.card-heading {
  align-items: baseline;
  justify-content: space-between;
  gap: 16rpx;
}

.card-note {
  @include ds-font-sans;
  color: $color-muted;
  font-size: $font-size-11;
  font-weight: $font-weight-medium;
  letter-spacing: $letter-spacing-08;
  white-space: nowrap;
}

.week-chart {
  display: flex;
  height: 100rpx;
  align-items: flex-end;
  gap: 18rpx;
  margin-top: 18rpx;
  padding: 0 4rpx;
}

.week-bar-column,
.capacity-bar-column {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  align-items: center;
  gap: 10rpx;
}

.week-bar {
  width: 32rpx;
  border-radius: 6rpx;
  background-color: $color-photo-backdrop;
}

.week-bar.active {
  background-color: $color-accent;
  opacity: 0.92;
}

.chart-label {
  @include ds-font-sans;
  @include ds-tabular-nums;
  color: $color-muted;
  font-size: $font-size-11;
  line-height: 1;
  white-space: nowrap;
}

.chart-label.active {
  color: $color-accent;
}

.capacity-chart {
  display: flex;
  height: 128rpx;
  align-items: flex-end;
  gap: 20rpx;
  margin-top: 18rpx;
  padding: 0 8rpx;
}

.capacity-chart.has-labels { height: 162rpx; }

.capacity-bar {
  width: 44rpx;
  border-radius: 6rpx;
  background-color: $color-photo-caption;
}

.capacity-bar.active {
  background-color: $color-accent;
}

.pen-chips {
  display: flex;
  gap: 16rpx;
  margin-top: 20rpx;
}

.pen-chip {
  display: flex;
  min-height: 52rpx;
  flex: 1;
  align-items: center;
  justify-content: center;
  padding: 12rpx 0;
  border: 2rpx solid transparent;
  border-radius: $radius-stamp;
  background-color: transparent;
}

.pen-chip text {
  @include ds-font-serif;
  color: $color-muted;
  font-size: $font-size-13;
  font-weight: $font-weight-bold;
  line-height: 1;
  white-space: nowrap;
}

.pen-chip.active {
  border-color: transparent;
  background-color: $color-accent-soft;
}

.pen-chip.active text {
  color: $color-accent;
}

.pen-chip-pressed {
  opacity: 0.78;
}

.sample-label {
  @include ds-font-sans;
  display: block;
  margin-top: 28rpx;
  color: $color-muted;
  font-size: $font-size-11;
  letter-spacing: $letter-spacing-08;
  line-height: $line-height-tight;
}

.sample-note {
  @include ds-font-kai;
  display: block;
  margin-top: 12rpx;
  padding-left: 20rpx;
  border-left: 4rpx solid rgba(181, 83, 42, 0.35);
  color: $color-accent;
  font-size: $font-size-15-5;
  letter-spacing: -0.75px;
  line-height: $line-height-note;
  text-decoration: underline dotted rgba(181, 83, 42, 0.55);
  text-underline-offset: 5px;
}

.manifesto {
  margin-top: 20rpx;
  padding-top: 16rpx;
}

.progress-state-banner {
  margin-bottom: 16rpx;
  padding: 20rpx 24rpx;
  border-radius: $radius-control;
  background: rgba(251, 248, 241, 0.95);
  color: $color-ink;
  font-size: $font-size-14;
}

.progress-state-banner__action {
  display: block;
  margin-top: 8rpx;
  color: $color-accent;
  font-weight: $font-weight-bold;
}

.progress-metric-skeleton,
.progress-chart-skeleton {
  width: 100%;
  min-height: 120rpx;
  border-radius: $radius-control;
  background: rgba(181, 83, 42, 0.1);
}

.progress-chart-skeleton {
  min-height: 160rpx;
}

.version-label {
  @include ds-font-sans;
  @include ds-tabular-nums;
  display: block;
  margin-top: 6rpx;
  color: $color-muted;
  font-size: $font-size-11;
  letter-spacing: $letter-spacing-18;
  text-align: center;
  white-space: nowrap;
}
</style>

