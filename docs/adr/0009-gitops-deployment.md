# ADR-0009：Workers 与 Kubernetes 分离部署

- 状态：已接受
- 日期：2026-11-21

## 背景

应用使用 Workers sockets、KV 和 D1，不能假设同一构建可直接作为普通 Node 服务运行。

## 决策

Cloudflare Workers 是主部署目标；Docker/Helm/ArgoCD 用于承载兼容层和运维工具，并在文档中明确绑定差异。CI 执行检查、镜像和 Helm 校验，CD 使用环境审批与分批发布。

## 影响

GitOps 配置可审查且不会混淆 Workers 与容器运行前提。生产 Helm 环境需要显式提供 KV/D1 兼容实现，不能仅凭容器启动就宣称功能等价。
