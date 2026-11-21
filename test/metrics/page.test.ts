import { describe, expect, it } from "vitest";
import { metricsPage } from "../../src/ui/metrics";

describe("metrics dashboard page", () => {
  it("renders ECharts, health tables and safely embedded data", () => {
    const html = metricsPage("admin@example.com", {
      sendTotal: 10,
      failureRate: 0.1,
      averageLatencyMs: 42,
      queueDepth: 2,
      rateLimitHits: 1,
      history: [{ bucket: "2024-01-01T00:00:00Z", value: 10 }],
      topErrors: [{ channel: "slack", error: '<script>alert("x")</script>', value: 1 }],
      channelHealth: [{ channel: "slack", sent: 9, failed: 1, averageLatencyMs: 42 }],
    });
    expect(html).toContain("echarts@5.6.0");
    expect(html).toContain("发送趋势");
    expect(html).toContain("通道健康度");
    expect(html).toContain("10.00%");
    expect(html).not.toContain('<script>alert("x")</script>');
    expect(html).toContain("&lt;script&gt;");
  });
});
