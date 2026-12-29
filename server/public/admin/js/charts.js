/** Chart.js 折线：日活 + 训练页。缺 Chart 或 entries 时静默降级。 */

let chart;

/** 页面卸载时一并释放图表的尺寸监听和画布引用。 */
export function destroyChart() {
  chart?.destroy();
  chart = undefined;
}

/** 条数都是整数，纵轴只用整数刻度。 */
const COUNT_TICKS = { stepSize: 1, precision: 0 };

function isCount(v) {
  return v != null && v !== "" && Number.isFinite(Number(v));
}

/** 这段时间里有没有任何一天拿到了微信日活。全是空值表示没有日活数据。 */
export function hasDauData(trend) {
  return (trend?.dau || []).some((p) => isCount(p?.dau));
}

export function renderTrend(canvas, trend) {
  const ChartLib = window.Chart;
  if (!canvas || !ChartLib) return;
  const series = trend || {};
  const entriesSeries = series.entries || [];
  const dauMap = new Map((series.dau || []).map((p) => [p.date, p.dau]));
  const labels = entriesSeries.map((p) => String(p.date).slice(5));
  const dau = entriesSeries.map((p) => {
    const v = dauMap.has(p.date) ? dauMap.get(p.date) : null;
    return isCount(v) ? Number(v) : null;
  });
  const entries = entriesSeries.map((p) => (p.count == null ? 0 : Number(p.count) || 0));
  // 没有微信日活时不画日活线，也不留空的「日活」纵轴，训练页改用左侧纵轴。
  const showDau = hasDauData(series);

  const datasets = [];
  if (showDau) {
    datasets.push({
      label: "日活",
      data: dau,
      borderColor: "#d9824b",
      backgroundColor: "rgba(217, 130, 75, 0.12)",
      tension: 0.35,
      spanGaps: true,
      yAxisID: "y",
    });
  }
  datasets.push({
    label: "训练页",
    data: entries,
    borderColor: "#2a3b5c",
    backgroundColor: "rgba(42, 59, 92, 0.08)",
    tension: 0.35,
    yAxisID: showDau ? "y1" : "y",
  });

  const scales = {
    y: { beginAtZero: true, ticks: { ...COUNT_TICKS }, title: { display: true, text: showDau ? "日活" : "训练页" } },
  };
  if (showDau) {
    scales.y1 = {
      beginAtZero: true,
      position: "right",
      grid: { drawOnChartArea: false },
      ticks: { ...COUNT_TICKS },
      title: { display: true, text: "训练页" },
    };
  }

  chart = new ChartLib(canvas, {
    type: "line",
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "top" } },
      scales,
    },
  });
}

export function renderWxTrend(canvas, trend) {
  const ChartLib = window.Chart;
  if (!canvas || !ChartLib || !trend?.length) return;
  const labels = trend.map((p) => String(p.date).slice(5));
  const uv = trend.map((p) => (p.visitUv == null ? null : p.visitUv));
  chart = new ChartLib(canvas, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "访问人数",
          data: uv,
          borderColor: "#d9824b",
          backgroundColor: "rgba(217, 130, 75, 0.12)",
          tension: 0.35,
          spanGaps: true,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: "top" } },
      scales: { y: { beginAtZero: true, ticks: { ...COUNT_TICKS } } },
    },
  });
}
