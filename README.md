# Notify Gateway

续期和备份任务的多通道通知中转站。多个项目共用一个网关，各自一把 API Key，按项目开关把结构化结果发到邮件、Telegram、Slack、Discord、Webhook、PushDeer、Server酱、Bark、飞书、钉钉、企业微信和 Matrix。

技术栈：Cloudflare Workers + KV + D1。管理后台是 Worker 直接输出的 HTML。

续期仓库接入上报接口：[docs/renew-client.md](docs/renew-client.md)。

## 能做什么

- 邮箱 + 密码登录，JWT 写入 HttpOnly Cookie
- 新建 / 编辑 / 软删除项目，默认打开邮件和 Telegram
- 每个项目独立 Base64 Key，HMAC-SHA256 后写入 KV（`project_key:{hash}`）
- `POST /api/notify` 结构化上报，支持 `level=partial` 和多账号混合状态
- 请求通道与项目开关取交集后再发送
- 任务写入 D1，后台可按项目、发送状态、时间筛选；支持勾选批量删除、单条删除，并下载 CSV
- IP 60 次/分钟、项目 120 次/分钟限流（可用 `RATE_LIMIT_IP` / `RATE_LIMIT_PROJECT` 调整）；正文不超过 5000 字
- 邮件失败最多尝试 2 次，Telegram 最多尝试 3 次
- 后台「设置」页配置 12 个通道，支持密码掩码、独立测试按钮、环境变量回退和指数退避重试
- Slack 支持 Webhook / Bot Token、blocks、附件和线程回复；Discord 支持 embed、链接按钮和 429 自动退避
- 通用 Webhook 支持自定义 Header / Body、HMAC-SHA256 签名和 SSRF 防护；群机器人支持卡片与 @ 所有人
- Matrix 支持普通房间消息与历史读取；Megolm 加密房间需要设备密钥会话，当前版本会明确拒绝而不是降级为明文
- 项目级模板支持按通道覆盖内置模板，详情页提供 CodeMirror 6 编辑器；无 eval 的 Handlebars 语法安全子集支持变量、条件、循环与 6 个白名单 Helper
- 调度框架提供指数退避 + 抖动、投递时间线、死信和手动重发；`runAt` 显式延迟发送，`batch=true` 合并同项目同分钟消息，Cron 每分钟恢复到期任务
- 统一 `/webhook/:provider` 入站支持 GitHub、GitLab、Gitea、Drone、ArgoCD 和自定义事件，提供原始 Body 签名验证、Header/JSONPath 映射及 IP/项目/Provider 独立限流
- 后台 `/webhooks` 支持端点新建、编辑、启停、测试和删除，签名密钥只完整显示一次
- 多租户支持 owner / admin / member / viewer 角色、团队邀请链接、成员管理和审计日志；项目、任务、Webhook 与通道设置按团队隔离
- 项目 API Key 支持 `team:read`、`project:write`、`notify:send`、`settings:manage` 作用域，通知入口强制校验 `notify:send`
- 指标同时写入 D1 和可选 Workers Analytics Engine，`/monitoring` 提供 ECharts 趋势、Top 错误和通道健康度，`/metrics` 导出 Prometheus 格式
- 每分钟检查失败率 >5%、平均延迟 >5 秒、队列积压 >1000，告警发送到「内部告警项目」并有 15 分钟冷却
- 本地未配齐通道时走 mock，接口和后台仍可完整演示

## 本地运行

```bash
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

打开 http://127.0.0.1:43147/setup 创建管理员（密码 8–128 字符）。需要真发信时，到后台 **设置** 填写 SMTP / Telegram，对外域名只填 `notify.example.com`。然后新建项目，在详情页复制 `NOTIFY_URL` 和 `NOTIFY_TOKEN`。

```bash
export NOTIFY_URL=http://127.0.0.1:43147/api/notify
export NOTIFY_TOKEN='项目完整 Key'
python3 examples/notify.py
```

未配置 SMTP / Telegram 时，通道会返回 `mock_*` messageId，任务仍记为已发送。

```bash
npm test
```

## 部署到 Cloudflare

SMTP / Telegram 仍然在上线后的 **设置** 页填写。应用运行只需要 `JWT_SECRET` 和 `KEY_HMAC_SECRET`；CI 部署另需 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`（见方式 B）。

### 方式 A：一键按钮（要公开的 GitHub / GitLab 仓库）

Cloudflare 的按钮只认 `github.com` / `gitlab.com` 的**公开**仓库，会自动：克隆到你的账号、引导创建（或选择）KV + D1、跑 Workers Builds。如果按钮没有自动建好资源，用方式 C 的 `npm run cf:setup` 补建。当前这份如果只在 Cursor Origin 私有仓，按钮点不开，先把代码推到 GitHub 再把下面 URL 换成你的仓库地址。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/2Bdou/notify-gateway)

设置页里按提示填两个密钥（可用 `openssl rand -base64 48` 各生成一串）。部署完成后打开 `https://<worker>.workers.dev/setup`。

### 方式 B：GitHub Actions（私有仓也能用）

把仓库推到 GitHub 后，在 **Settings → Secrets and variables → Actions** 加：

| Secret                  | 说明                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | 自定义 Token：Workers Scripts Edit、Workers KV Storage Edit、D1 Edit、Account Settings Read |
| `CLOUDFLARE_ACCOUNT_ID` | Dashboard 右侧 Account ID                                                                   |
| `JWT_SECRET`            | `openssl rand -base64 48`                                                                   |
| `KEY_HMAC_SECRET`       | 另生成一串，不要和 JWT 相同                                                                 |

推到 `main` 或手动 **Run workflow** 就会：跑测试 → 没有真实 ID 时自动建 `notify-projects` / `notify-tasks` → 建表 → 部署 Worker → 写入两个 Secret。

工作流文件：`.github/workflows/deploy.yml`。

### 方式 C：本机一条命令

```bash
npx wrangler login
npm run cf:setup
```

会创建（或复用）KV / D1，写入本地 `wrangler.toml`（不要把真实 id 提交进 git），建表并部署。

### 上线后

1. 打开 `https://<worker>/setup` 创建管理员
2. 打开 **设置**：填 SMTP / Telegram；对外域名只填 `notify.example.com`（程序补齐 `https://` 和 `/api/notify`）
3. 后台新建项目，在详情页复制 `NOTIFY_URL` 和 `NOTIFY_TOKEN`（或「复制两行」），配到续期仓库。

后续续期 / 备份仓库怎么调接口、字段和错误码，见 **[docs/renew-client.md](docs/renew-client.md)**。Python 示例：`examples/notify.py`。

Workers 没有完整 Node 运行时，邮件通道用 `cloudflare:sockets` 直连你的第三方 SMTP（465 隐式 TLS；587 / 2525 STARTTLS），而不是 nodemailer。认证会按服务器 EHLO 广播的能力自动选择 `AUTH PLAIN` 或 `AUTH LOGIN`。25 端口被 Cloudflare 禁止出站，不要使用。

## SMTP 排查

| 报错                                             | 原因                                                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `504 5.7.4 Unsupported authentication mechanism` | 服务器不支持 `AUTH LOGIN`。程序会优先尝试 `AUTH PLAIN`；两者都不支持时会直接报出服务器广播的机制       |
| `535 5.7.8 Authentication failed`                | 用户名或密码不对。常见原因是授权码尾部带了空格 / 换行，或用了登录密码而不是客户端授权码                |
| `SMTP timeout`                                   | 连接或 TLS 阶段失败。检查端口（465 隐式 TLS，587 / 2525 STARTTLS），以及服务商是否限制 Cloudflare 出站 |
| `Connections to port 25 are prohibited`          | Cloudflare Workers 禁止出站 25 端口，换 465 / 587 / 2525                                               |

设置页的「测试邮件」会直接显示服务器原始响应；先测试、再保存。

## 接口

| 路径                           | 方法         | 说明                                                     |
| ------------------------------ | ------------ | -------------------------------------------------------- |
| `/api/setup`                   | POST         | 首次创建管理员（表单）                                   |
| `/api/notify`                  | POST         | 项目 Key 上报                                            |
| `/api/auth/login`              | POST         | 登录，返回 JWT                                           |
| `/api/auth/logout`             | POST         | 登出                                                     |
| `/api/projects`                | GET / POST   | 项目列表 / 新建                                          |
| `/api/projects/:id`            | PUT / DELETE | 编辑 / 软删除                                            |
| `/api/projects/:id/regenerate` | POST         | 轮换 Key                                                 |
| `/api/tasks`                   | GET          | 任务列表                                                 |
| `/api/tasks/delete`            | POST         | 按 ID 批量删除（表单 `ids` 或 JSON `{ ids: number[] }`） |
| `/api/tasks/delete-filtered`   | POST         | 删除当前筛选条件下的全部任务                             |
| `/api/tasks/:id`               | GET / DELETE | 任务详情 / 删除一条                                      |
| `/api/tasks/export`            | GET          | 发送日志 CSV                                             |
| `/api/settings`                | GET / PUT    | 通道设置（密码只回显掩码）                               |
| `/api/settings/test-:channel`  | POST         | 试发指定通道，12 个通道均有对应表单按钮                  |
| `/api/settings/test/:channel`  | POST         | 通用 JSON 测试入口                                       |
| `/health`                      | GET          | KV / D1 / 通道是否已配齐                                 |

表里只列 JSON / 表单接口；`/setup`、`/login`、`/dashboard` 等 HTML 页面路由，以及表单提交用的 `POST /api/projects/:id`、`POST /api/tasks/:id` 未列出。

## 存储

KV

| Key                     | 含义                       |
| ----------------------- | -------------------------- |
| `admin:{email}`         | 管理员密码哈希             |
| `project:{id}`          | 项目 JSON                  |
| `project_key:{keyHash}` | Key → 项目 ID              |
| `ratelimit:*`           | 限流计数                   |
| `settings:channels`     | 后台配置的 SMTP / Telegram |

D1 表：`admins`、`projects`、`tasks`。项目删除是软删，任务历史保留，对应 Key 映射立即失效。
