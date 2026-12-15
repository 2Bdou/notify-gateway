# ADR-0002：无 eval 的 Handlebars 语法安全子集

- 状态：已接受
- 日期：2026-11-21

## 背景

Workers 不允许依赖动态 `eval/new Function` 的模板编译方式，项目级自定义模板还必须隔离任意 JavaScript。

## 决策

实现 Handlebars 常用语法安全子集，支持变量、条件、循环、else 和 6 个白名单 Helper，使用有界编译缓存。Slack/Discord JSON 输出必须为非空对象。

## 影响

项目模板可在 Worker 内安全执行。它不是官方 Handlebars 完整实现；复杂 partial、装饰器和自定义运行时 Helper 不在支持范围内。
