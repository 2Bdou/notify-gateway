# ADR-0008：集中元数据驱动 OpenAPI 文档

- 状态：已接受
- 日期：2026-11-21

## 背景

路由集中在 `src/index.ts`，手写 OpenAPI 容易漂移，而当前工程没有装饰器体系。

## 决策

在 `src/docs/openapi.ts` 集中维护操作元数据，`scripts/generate-docs.ts` 校验关键路由并生成 YAML、JSON 和 Redoc 页面。所有操作必须提供请求/响应示例。

## 影响

文档可在 CI 测试后自动发布。当前不是 `hono-openapi` 装饰器生成；迁移到装饰器时应保留同一输出契约。
