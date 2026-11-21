# ADR-0004：原始 Body 签名与最小映射面

- 状态：已接受
- 日期：2026-11-21

## 背景

入站 Webhook 在解析 JSON 后重新编码会破坏部分 Provider 的签名，任意字段映射也会扩大权限面。

## 决策

先读取原始 Body 并验证签名，再解析和转换。Header/JSONPath 映射只允许覆盖 `source/title/content/level`，JSONPath 不支持表达式执行。入站限流与通知 API 分离。

## 影响

签名校验与 Provider fixture 可重复测试。端点必须绑定项目，禁用项目或端点无法触发通知。
