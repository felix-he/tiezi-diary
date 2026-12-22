<!-- 启动时恢复登录与当前账号日记，并记录分享入口。 -->
<script setup lang="ts">
import { onLaunch, onShow } from "@dcloudio/uni-app";
import { parseShareIngress } from "@/domain/share-sanitize";
import { refreshJournalDocuments } from "@/data/journal-records";
import { trackQrEnter } from "@/utils/track";

/** 前后台切换优先采用最近一次进入小程序的参数。 */
function readEnterQuery(): Record<string, unknown> {
  try {
    const enter = uni.getEnterOptionsSync?.() as {
      query?: Record<string, unknown>;
      scene?: number;
    } | undefined;
    if (enter?.query && Object.keys(enter.query).length) {
      return { ...enter.query };
    }
  } catch {
    /* ignore */
  }
  try {
    const launch = uni.getLaunchOptionsSync?.() as {
      query?: Record<string, unknown>;
      scene?: string | number;
    } | undefined;
    if (launch?.query) {
      const query = { ...launch.query };
      if (launch.scene != null && query.scene == null) {
        query.scene = String(launch.scene);
      }
      return query;
    }
  } catch {
    /* ignore */
  }
  return {};
}

/** 记录由分享入口启动的访问。 */
function trackShareIngress(query: Record<string, unknown>): void {
  const parsed = parseShareIngress(query);
  if (!parsed.fromShare) return;
  trackQrEnter({
    source: "share",
    diaryId: parsed.diaryId,
    referrerUserId: parsed.userId,
  });
}

onLaunch((options) => {
  trackQrEnter({ source: "app_launch" });
  const query = { ...((options?.query || {}) as Record<string, unknown>) };
  const scene = (options as { scene?: string | number })?.scene;
  if (scene != null && query.scene == null) {
    query.scene = String(scene);
  }
  trackShareIngress(query);
  void refreshJournalDocuments();
});

onShow(() => {
  trackShareIngress(readEnterQuery());
});
</script>

<style lang="scss">
@use "./styles/tokens.scss" as *;
@use "./styles/fonts.scss" as *;

page {
  @include page-tokens;
  position: relative;
  background-color: $color-paper;
  @include ds-font-serif;
  min-height: 100%;
  font-size: $font-size-14;
  line-height: $line-height-title;
  letter-spacing: $letter-spacing-02;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

view,
text {
  box-sizing: border-box;
}

button {
  appearance: none;
  margin: 0;
  border: 0;

  &::after {
    border: 0;
  }
}


::-webkit-scrollbar {
  display: none;
}
</style>
