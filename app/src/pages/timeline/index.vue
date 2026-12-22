<!-- 按月查阅已保存的训练日记。 -->
<template>
  <view class="timeline-page" data-qa="page-timeline" :style="pageSafeAreaStyle">
    <view class="timeline-content" data-qa="page-content">
      <view class="caption-row">
        <text class="caption">TIEZI JOURNAL</text>
      </view>

      <view class="heading-row">
        <text class="page-title">我的训练册</text>
        <StampBadge
          v-if="baselineMode || screenState || !state"
          class="streak-seal"
          :text="timelineView.streakSealText"
          size="medium"
          tone="accent"
          :rotate="-4"
        />
      </view>

      <view class="archive-hint-row">
        <text class="caption-right">按月翻回去</text>
        <button
          class="timeline-cta"
          data-qa="timeline-capture-cta"
          hover-class="is-pressed"
          hover-stay-time="120"
          @click="openTalk"
        >
          记今天的训练
        </button>
      </view>

      <view
        class="timeline"
        :class="{ 'timeline--empty': timelineView.mode === 'empty' }"
      >
        <view class="timeline-axis" aria-hidden="true" />

        <view
          v-if="timelineView.showEntrySkeleton"
          class="timeline-skeleton"
          data-qa="timeline-state-loading"
        >
          <view class="timeline-skeleton__row" />
          <view class="timeline-skeleton__row" />
        </view>

        <template v-else-if="timelineView.showMonthGroups">
          <TimelineMonthGroup
            v-for="(group, groupIndex) in timelineGroups"
            :key="group.monthLabel"
            :month-label="group.monthLabel"
            :month-en="group.monthEn"
            :rotate="groupIndex % 2 === 0 ? -2 : 2"
          >
            <TimelineEntryRow
              v-for="(entry, entryIndex) in group.entries"
              :id="entry.id"
              :key="entry.id"
              :date-display="entry.dateDisplay"
              :stamp="entry.stamp"
              :date-chip="entry.dateChip"
              :title="entry.title"
              :summary="entry.summary"
              :photo-src="entry.photoRef ? paths[entry.photoRef] : entry.fixturePhoto?.thumbnailUrl"
              :photo-alt="entry.fixturePhoto?.altText ?? '日记照片'"
              :photo-rotation="
                timelinePhotoDisplayRotationDeg(
                  groupOffsets[groupIndex] + entryIndex,
                )
              "
              :today-state="entry.todayState"
            />
          </TimelineMonthGroup>
        </template>

        <view
          v-if="timelineView.mode === 'empty'"
          class="archive-note"
          data-qa="timeline-state-empty"
        >
          <view class="archive-dot" aria-hidden="true" />
          <text class="archive-copy">{{ timelineView.footerCopy }}</text>
        </view>
        <view
          v-else-if="timelineView.mode === 'error'"
          class="archive-note"
          data-qa="timeline-state-error"
        >
          <view class="archive-dot" aria-hidden="true" />
          <text class="archive-copy">{{ timelineView.footerCopy }}</text>
          <view
            v-if="timelineView.stateAction"
            class="timeline-state-action"
            data-qa="timeline-state-retry"
            @click="reload(true)"
          >
            <text>{{ timelineView.stateAction }}</text>
          </view>
        </view>
        <view v-else-if="timelineView.showArchiveFooter" class="archive-note">
          <view class="archive-dot" aria-hidden="true" />
          <text class="archive-copy">{{ timelineView.footerCopy }}</text>
        </view>
      </view>
    </view>

    <app-tab-bar current="timeline" :style="pageSafeAreaStyle" />
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { onLoad, onShow } from "@dcloudio/uni-app";
import { getPageSafeAreaStyle } from "@/utils/safe-area";
import { talkRoute } from "@/utils/routes";
import StampBadge from "@/components/design-system/StampBadge.vue";
import TimelineMonthGroup from "@/components/timeline-baseline/TimelineMonthGroup.vue";
import TimelineEntryRow from "@/components/timeline-baseline/TimelineEntryRow.vue";
import { E14_TIMELINE_VM } from "@/fixtures";
import { listJournalDocuments } from "@/data/journal-records";
import { useJournalMedia } from "@/pages/use-journal-media";
import { useJournalList } from "@/pages/use-journal-list";
import {
  resolveRouteQueryFromLoad,
  resolveRouteQueryFromShow,
  screenStateFromRouteQuery,
} from "@/pages/screen-query-state";
import {
  buildTimelineViewModel,
  isTimelineBaselineQuery,
  normalizeTimelineScreenState,
  screenQueryOverridesBaseline,
  timelineGroupOffsets,
  timelinePhotoDisplayRotationDeg,
} from "./timeline-view";

const pageSafeAreaStyle = getPageSafeAreaStyle();
const baselineMode = ref(false);
const screenState = ref<ReturnType<typeof normalizeTimelineScreenState>>(null);
const { state, reload } = useJournalList();

const timelineView = computed(() =>
  buildTimelineViewModel({
    baseline:
      baselineMode.value &&
      !screenQueryOverridesBaseline(screenState.value),
    entries: listJournalDocuments(),
    baselineGroups: E14_TIMELINE_VM.groups,
    fixtureState: screenState.value ?? (baselineMode.value ? null : state.value),
  }),
);

const timelineGroups = computed(() => timelineView.value.groups);
const photoRefs = computed(() => timelineGroups.value.flatMap((group) => group.entries.flatMap((entry) => entry.photoRef ? [entry.photoRef] : [])));
const { paths } = useJournalMedia(() => photoRefs.value);
const groupOffsets = computed(() => timelineGroupOffsets(timelineGroups.value));

/** 从训练册打开当天聊天。 */
function openTalk(): void {
  uni.navigateTo({ url: talkRoute("timeline") });
}

/** 解析开发期示例页状态。 */
function applyTimelineRouteQuery(query: Record<string, unknown>): void {
  screenState.value = import.meta.env.DEV ? screenStateFromRouteQuery(query) : null;
  if (query.baseline !== undefined) {
    baselineMode.value = import.meta.env.DEV && isTimelineBaselineQuery(query);
  } else if (screenState.value !== null) {
    baselineMode.value = false;
  }
}

onLoad((options) => {
  applyTimelineRouteQuery(resolveRouteQueryFromLoad(options as Record<string, unknown>));
});

onShow(() => {
  applyTimelineRouteQuery(resolveRouteQueryFromShow());
  if (!baselineMode.value && !screenState.value) void reload();
});
</script>

<style lang="scss" scoped>
@use "../../styles/design-system.scss" as *;

.timeline-page {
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

.timeline-content {
  display: flex;
  width: 100%;
  max-width: 750rpx;
  min-height: calc(100vh - 36rpx - var(--safe-area-inset-top, env(safe-area-inset-top)));
  flex-direction: column;
  margin: 0 auto;
  padding: 0 32rpx calc(168rpx + var(--safe-area-inset-bottom, env(safe-area-inset-bottom))) 40rpx;
}

.caption-row,
.heading-row,
.archive-note {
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
  letter-spacing: $letter-spacing-08;
  white-space: nowrap;
}

.heading-row {
  align-items: flex-start;
  justify-content: space-between;
  gap: 24rpx;
  margin-top: 24rpx;
}

.archive-hint-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}

.page-title {
  color: $color-ink;
  font-size: $font-size-26;
  font-weight: $font-weight-black;
  letter-spacing: $letter-spacing-04;
  line-height: $line-height-tight;
}

.streak-seal {
  flex-shrink: 0;
  margin-top: 12rpx;
}

.timeline {
  position: relative;
  flex: 1;
  margin-top: 32rpx;
  padding-left: 48rpx;
}

.timeline--empty {
  display: flex;
  min-height: 360rpx;
  flex: 0 0 auto;
  flex-direction: column;
}

.timeline--empty .archive-note {
  margin-top: auto;
}

.timeline-axis {
  position: absolute;
  top: 12rpx;
  bottom: 12rpx;
  left: 23rpx;
  width: 2rpx;
  background: $color-line;
}

.archive-note {
  position: relative;
  align-items: center;
  gap: 16rpx;
  margin-top: 24rpx;
  padding-left: 4rpx;
}

.archive-dot {
  position: absolute;
  left: -30rpx;
  width: 14rpx;
  height: 14rpx;
  border: 3rpx solid $color-accent;
  border-radius: $radius-pill;
  background: $color-paper;
}

.archive-copy {
  @include ds-font-sans;
  color: $color-muted;
  font-size: $font-size-11;
  line-height: $line-height-tight;
}

.timeline-skeleton__row {
  height: 120rpx;
  margin-bottom: 20rpx;
  border-radius: $radius-control;
  background: rgba(181, 83, 42, 0.1);
}

.timeline-state-action {
  margin-top: 8rpx;
  color: $color-accent;
  font-size: $font-size-12;
  font-weight: $font-weight-bold;
}

.timeline-cta {
  @include ds-reset-button;
  @include ds-pressable;
  @include ds-focus-ring;
  @include ds-font-sans;
  display: inline-flex;
  min-height: 44px;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  padding: 0 12rpx;
  border-radius: $radius-control;
  color: $color-accent;
  background-color: transparent;
  font-size: $font-size-12;
  font-weight: $font-weight-bold;
  line-height: $line-height-tight;
  white-space: nowrap;
}

.timeline-cta.is-pressed {
  background-color: $color-accent-soft;
}
</style>
