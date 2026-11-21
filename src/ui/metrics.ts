import type { DashboardMetrics } from "../metrics/collector";
import { attr, esc } from "./escape";
import { layout } from "./layout";

export function metricsPage(email: string, metrics: DashboardMetrics): string {
  const errors = metrics.topErrors
    .map((item) => `<tr><td>${esc(item.channel)}</td><td>${item.value}</td><td>${esc(item.error)}</td></tr>`)
    .join("");
  const health = metrics.channelHealth
    .map(
      (item) =>
        `<tr><td>${esc(item.channel)}</td><td>${item.sent}</td><td>${item.failed}</td><td>${item.averageLatencyMs.toFixed(1)}ms</td></tr>`,
    )
    .join("");
  return layout({
    title: "监控",
    email,
    active: "/monitoring",
    body: `
      <div class="page-head"><div><h1>监控</h1><p class="sub">近 24 小时发送趋势、Top 错误与通道健康度。每 30 秒自动刷新。</p></div><a class="btn ghost" href="/metrics">Prometheus</a></div>
      <div id="metrics-data" data-metrics="${attr(JSON.stringify(metrics))}">
        <div class="meter">
          <div class="meter-item meter-lead"><span>发送总数</span><b>${metrics.sendTotal}</b></div>
          <div class="meter-item"><span>失败率</span><b>${(metrics.failureRate * 100).toFixed(2)}%</b></div>
          <div class="meter-item"><span>平均延迟</span><b>${metrics.averageLatencyMs.toFixed(1)}ms</b></div>
          <div class="meter-item"><span>队列深度</span><b>${metrics.queueDepth}</b></div>
          <div class="meter-item"><span>限流次数</span><b>${metrics.rateLimitHits}</b></div>
        </div>
        <div class="detail-grid">
          <div class="card"><strong>发送趋势</strong><div id="metrics-trend" style="height:320px"></div></div>
          <div class="card"><strong>通道健康度</strong><div id="metrics-channels" style="height:320px"></div></div>
        </div>
        <div class="card mb"><strong>Top 错误</strong>${errors ? `<table><thead><tr><th>通道</th><th>次数</th><th>错误</th></tr></thead><tbody>${errors}</tbody></table>` : `<div class="empty">当前时间窗口没有错误。</div>`}</div>
        <div class="card"><strong>通道明细</strong>${health ? `<table><thead><tr><th>通道</th><th>成功</th><th>失败</th><th>平均延迟</th></tr></thead><tbody>${health}</tbody></table>` : `<div class="empty">暂无通道指标。</div>`}</div>
      </div>
      <script type="module">
        const metricsRoot = document.getElementById("metrics-data");
        let trendChart;
        let channelChart;
        let echarts;
        const initialMetrics = JSON.parse(metricsRoot.dataset.metrics || "{}");
        const drawMetrics = (data) => {
          if (!echarts) return;
          if (!trendChart) trendChart = echarts.init(document.getElementById("metrics-trend"));
          if (!channelChart) channelChart = echarts.init(document.getElementById("metrics-channels"));
          trendChart.setOption({
            tooltip: { trigger: "axis" },
            xAxis: { type: "category", data: (data.history || []).map((item) => item.bucket) },
            yAxis: { type: "value", minInterval: 1 },
            series: [{ type: "line", smooth: true, areaStyle: {}, data: (data.history || []).map((item) => item.value), name: "发送量" }],
          });
          const health = data.channelHealth || [];
          channelChart.setOption({
            tooltip: { trigger: "axis" },
            legend: { data: ["成功", "失败"] },
            xAxis: { type: "category", data: health.map((item) => item.channel) },
            yAxis: { type: "value", minInterval: 1 },
            series: [
              { name: "成功", type: "bar", stack: "total", itemStyle: { color: "#3ecf8e" }, data: health.map((item) => item.sent) },
              { name: "失败", type: "bar", stack: "total", itemStyle: { color: "#f31260" }, data: health.map((item) => item.failed) },
            ],
          });
        };
        const refreshMetrics = async () => {
          const response = await fetch("/api/metrics", { headers: { Accept: "application/json" } });
          if (response.ok) drawMetrics(await response.json());
        };
        try {
          echarts = await import("https://cdn.jsdelivr.net/npm/echarts@5.6.0/+esm");
          drawMetrics(initialMetrics);
          setInterval(refreshMetrics, 30000);
        } catch {
          document.getElementById("metrics-trend").textContent = "图表资源加载失败，请查看下方表格。";
          document.getElementById("metrics-channels").textContent = "图表资源加载失败，请查看下方表格。";
        }
      </script>`,
  });
}
