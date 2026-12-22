/** Chart.js 折线：日活 + 训练页。缺 Chart 或 entries 时静默降级。 */

let chart;

/** 页面卸载时一并释放图表的尺寸监听和画布引用。 */
export function destroyChart() {
  chart?.destroy();
  chart = undefined;
}

export function renderTrend(canvas, trend) {
  const ChartLib = window.Chart;
  if (!canvas || !ChartLib) return;
  const entriesSeries = trend.entries || [];
  const dauMap = new Map((trend.dau || []).map((p) => [p.date, p.dau]));
  const labels = entriesSeries.map((p) => String(p.date).slice(5));
  const dau = entriesSeries.map((p) => {
    const v = dauMap.has(p.date) ? dauMap.get(p.date) : null;
    return v == null ? null : v;
  });
  const entries = entriesSeries.map((p) => (p.count == null ? 0 : Number(p.count) || 0));

  chart = new ChartLib(canvas, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "日活",
          data: dau,
          borderColor: "#d9824b",
          backgroundColor: "rgba(217, 130, 75, 0.12)",
          tension: 0.35,
          spanGaps: true,
          yAxisID: "y",
        },
        {
          label: "训练页",
          data: entries,
          borderColor: "#2a3b5c",
          backgroundColor: "rgba(42, 59, 92, 0.08)",
          tension: 0.35,
          yAxisID: "y1",
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "top" } },
      scales: {
        y: { beginAtZero: true, title: { display: true, text: "日活" } },
        y1: {
          beginAtZero: true,
          position: "right",
          grid: { drawOnChartArea: false },
          title: { display: true, text: "训练页" },
        },
      },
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
      scales: { y: { beginAtZero: true } },
    },
  });
}
