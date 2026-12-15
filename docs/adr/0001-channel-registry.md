# ADR-0001：统一通道注册表

- 状态：已接受
- 日期：2026-11-21

## 背景

邮件和 Telegram 的发送、设置、校验、健康检查分散在多个硬编码分支，新增通道会扩大维护风险。

## 决策

使用 `src/channels/registry.ts` 统一分发，通道独立实现 `sendXxx`、`validateConfig` 和 `mockResult`。扩展通道使用声明式设置元数据驱动表单和掩码。

## 影响

新增通道只需注册一次。HTTP 通道共享 429/5xx 退避和 URL 安全校验；SMTP 保留 Workers sockets 实现。
