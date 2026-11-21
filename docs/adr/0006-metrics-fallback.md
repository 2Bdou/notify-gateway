# ADR-0006：D1 与 Analytics Engine 双写指标

- 状态：已接受
- 日期：2026-11-21

## 背景

Analytics Engine 适合聚合分析，但仪表盘和告警不能依赖可选外部绑定的可用性。

## 决策

指标同时写 D1 `metric_events` 和可选 Analytics Engine，任一写入失败都不阻断通知主流程。Prometheus、仪表盘和阈值告警使用 D1 查询作为可读回退。

## 影响

部署没有 Analytics Engine 时仍有完整监控数据。D1 写入增加少量延迟，需要后续按保留期清理历史指标。
