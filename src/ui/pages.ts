import { API_SCOPES } from "../auth/team";
import { CHANNEL_LABELS, CHANNELS, EXTENDED_CHANNELS } from "../channels/names";
import type { ExtendedChannel } from "../channels/names";
import { CHANNEL_SETTING_FIELDS } from "../channels/settings-schema";
import type { SettingField } from "../channels/settings-schema";
import { maskKey } from "../projects";
import type { DeadLetterRecord, DeliveryAttemptRecord } from "../scheduler/retry";
import type { PublicIntegration, PublicSettings } from "../settings";
import type { Channel, Project, TaskRecord } from "../types";
import { attr, esc } from "./escape";
import { layout } from "./layout";
import { templateEditor } from "./template-editor";

export function loginPage(opts?: { error?: string; next?: string }): string {
  return layout({
    title: "登录",
    body: `
      <div class="card">
        <h1>通知中转站</h1>
        <p class="sub">用管理员邮箱登录，管理项目密钥与发送记录。</p>
        ${opts?.error ? `<div class="flash" role="alert">${esc(opts.error)}</div>` : ""}
        <form method="post" action="/api/auth/login">
          <input type="hidden" name="next" value="${attr(opts?.next || "/dashboard")}">
          <div class="field"><label>邮箱</label><input name="email" type="email" required autocomplete="username"></div>
          <div class="field"><label>密码</label><input name="password" type="password" required autocomplete="current-password"></div>
          <button type="submit">登录</button>
        </form>
      </div>`,
  });
}

export function setupPage(opts?: { error?: string }): string {
  return layout({
    title: "初始化",
    body: `
      <div class="card">
        <h1>创建管理员</h1>
        <p class="sub">首次部署需要一个邮箱账号。密码至少 8 位，哈希后写入 KV 与 D1。</p>
        ${opts?.error ? `<div class="flash" role="alert">${esc(opts.error)}</div>` : ""}
        <form method="post" action="/api/setup">
          <div class="field"><label>管理员邮箱</label><input name="email" type="email" required autocomplete="username"></div>
          <div class="field"><label>密码</label><input name="password" type="password" required minlength="8" autocomplete="new-password"></div>
          <button type="submit">创建并进入后台</button>
        </form>
      </div>`,
  });
}

export function notFoundPage(email?: string): string {
  return layout({
    title: "找不到页面",
    email,
    body: `
      <div class="card">
        <h1>找不到这个页面</h1>
        <p class="sub">地址可能写错了，或者页面已经移走。</p>
        <a class="btn" href="/">回到首页</a>
      </div>`,
  });
}

export function dashboardPage(
  email: string,
  stats: { projects: number; total: number; sent: number; partial: number; failed: number },
  recent: TaskRecord[],
  names: Record<string, string>,
): string {
  return layout({
    title: "总览",
    email,
    active: "/dashboard",
    body: `
      <div class="section-head flush">
        <div>
          <h1>总览</h1>
          <p class="sub">续期与备份任务的统一上报入口。每个项目一把独立 Key。</p>
        </div>
      </div>
      <div class="meter">
        ${stat("项目", stats.projects, true)}
        ${stat("任务", stats.total)}
        ${stat("已送达", stats.sent)}
        ${stat("部分失败", stats.partial + stats.failed)}
      </div>
      <div class="card">
        <div class="section-head flush">
          <strong>最近任务</strong>
          <a href="/tasks">查看全部</a>
        </div>
        ${taskTable(recent, names)}
      </div>`,
  });
}

export function projectsPage(email: string, projects: Project[], flash?: string): string {
  const rows = projects
    .map(
      (p) => `<tr>
        <td><a href="/projects/${attr(p.id)}">${esc(p.name)}</a></td>
        <td class="mono">${esc(maskKey(p.apiKey))}</td>
        <td>${p.channels.map((c) => `<span class="badge tag">${esc(c)}</span>`).join(" ")}</td>
        <td>${p.enabled ? '<span class="badge success">开启</span>' : '<span class="badge failed">关闭</span>'}</td>
        <td>${esc(fmtTime(p.createdAt))}</td>
      </tr>`,
    )
    .join("");

  return layout({
    title: "项目",
    email,
    active: "/projects",
    flash,
    body: `
      <div class="page-head">
        <div><h1>项目</h1><p class="sub">新建后立刻生成 Key。到详情页复制接入地址和 Token。</p></div>
      </div>
      <div class="card mb">
        <form method="post" action="/api/projects">
          <div class="create-bar">
            <div class="field"><label>项目名称</label><input name="name" required placeholder="例如 puratya-renew"></div>
            ${channelCheckboxes(["email", "telegram"])}
            ${scopeCheckboxes(["notify:send"])}
            <button type="submit">新建项目</button>
          </div>
        </form>
      </div>
      <div class="card">
        ${
          rows
            ? `<table><thead><tr><th>名称</th><th>API Key</th><th>通道</th><th>状态</th><th>创建</th></tr></thead><tbody>${rows}</tbody></table>`
            : `<div class="empty">还没有项目。先创建一个，再把 Key 配到续期仓库的 NOTIFY_TOKEN。</div>`
        }
      </div>`,
  });
}

export function projectDetailPage(
  email: string,
  project: Project,
  stats: { total: number; sent: number; partial: number; failed: number },
  opts: { revealedKey?: string; notifyUrl: string },
): string {
  const token = opts.revealedKey || "";
  const secrets = token ? `NOTIFY_URL=${opts.notifyUrl}\nNOTIFY_TOKEN=${token}` : `NOTIFY_URL=${opts.notifyUrl}`;
  const tokenBox = token
    ? `<div class="copyrow"><div class="keybox mono">${esc(token)}</div>
        <button type="button" class="ghost" data-copy="${attr(token)}">复制</button></div>
        <p class="hint">完整 Token 只在新建或重新生成时显示一次。</p>`
    : `<div class="copyrow"><div class="keybox mono">${esc(maskKey(project.apiKey))}</div></div>
        <p class="hint">完整 Token 已隐藏。需要新值请重新生成 Key。</p>`;

  return layout({
    title: project.name,
    email,
    active: "/projects",
    body: `
      <div class="page-head">
        <div>
          <p class="back"><a href="/projects">返回项目</a></p>
          <h1>${esc(project.name)}</h1>
          <p class="sub">${esc(project.id)} · ${project.enabled ? "开启" : "关闭"} · ${esc(maskKey(project.apiKey))}</p>
        </div>
        <div class="statline">
          <span>任务 <b>${stats.total}</b></span>
          <span>送达 <b>${stats.sent}</b></span>
          <span>部分失败 <b>${stats.partial}</b></span>
          <span>失败 <b>${stats.failed}</b></span>
        </div>
      </div>
      <div class="detail-grid">
        <div class="card">
          <div class="copy-label">
            <strong>续期项目接入</strong>
            <button type="button" class="ghost" data-copy="${attr(secrets)}">${token ? "复制两行" : "复制 URL"}</button>
          </div>
          <p class="hint">贴到该仓库的 GitHub Secrets / 环境变量。每个项目一把 Token，不要共用。</p>
          <div class="cred-grid">
            <div class="field">
              <label>NOTIFY_URL</label>
              <div class="copyrow">
                <div class="keybox mono">${esc(opts.notifyUrl)}</div>
                <button type="button" class="ghost" data-copy="${attr(opts.notifyUrl)}">复制</button>
              </div>
            </div>
            <div class="field">
              <label>NOTIFY_TOKEN</label>
              ${tokenBox}
            </div>
          </div>
        </div>
        <div class="card">
          <form method="post" action="/api/projects/${attr(project.id)}">
            <input type="hidden" name="_method" value="PUT">
            <div class="field"><label>名称</label><input name="name" value="${attr(project.name)}" required></div>
            <div class="field">
              <label>通道与开关</label>
              <div class="channels">
                ${channelCheckboxes(project.channels)}
                <label class="chk"><input type="checkbox" name="enabled" ${project.enabled ? "checked" : ""}> 允许上报</label>
              </div>
            </div>
            <div class="field"><label>API Key 作用域</label><div class="channels">${scopeCheckboxes(project.scopes || ["notify:send"])}</div></div>
            <div class="tight-actions">
              <button type="submit">保存</button>
            </div>
          </form>
          <div class="tight-actions">
            <form method="post" action="/api/projects/${attr(project.id)}/regenerate">
              <button class="ghost" type="submit">重新生成 Key</button>
            </form>
            <form method="post" action="/api/projects/${attr(project.id)}" onsubmit="return confirm('软删除后 Key 立即失效，历史任务会保留。')">
              <input type="hidden" name="_method" value="DELETE">
              <button class="danger" type="submit">软删除</button>
            </form>
          </div>
        </div>
      </div>
      ${templateEditor(project)}`,
  });
}

export function tasksPage(
  email: string,
  items: TaskRecord[],
  names: Record<string, string>,
  projects: Project[],
  query: { projectId?: string; status?: string; from?: string; to?: string; offset?: number; limit?: number },
  total: number,
  flash?: { kind: "ok" | "err"; text: string },
): string {
  const options = projects
    .map((p) => `<option value="${attr(p.id)}" ${query.projectId === p.id ? "selected" : ""}>${esc(p.name)}</option>`)
    .join("");
  const statuses = ["", "pending", "sent", "partial", "failed"]
    .map((s) => `<option value="${s}" ${query.status === s ? "selected" : ""}>${s || "全部状态"}</option>`)
    .join("");
  const limit = query.limit && query.limit > 0 ? query.limit : 50;
  const offset = query.offset && query.offset > 0 ? query.offset : 0;
  const qs = taskQueryParams(query);
  const hasFilter = Boolean(query.projectId || query.status || query.from || query.to);
  const banner = flash ? `<div class="${flash.kind === "ok" ? "okflash" : "badflash"}">${esc(flash.text)}</div>` : "";
  const from = offset + 1;
  const to = Math.min(offset + items.length, total);
  const range = total ? `${from}-${to}` : "0";
  const filterNote = hasFilter ? "当前筛选" : "全部任务";

  return layout({
    title: "任务",
    email,
    active: "/tasks",
    body: `
      <div class="section-head">
        <div><h1>任务</h1><p class="sub">${esc(filterNote)}，共 ${total} 条。勾选后可批量删除，也可单条删除。</p></div>
        <a class="btn ghost" href="/api/tasks/export?${qs.toString()}">下载 CSV</a>
      </div>
      ${banner}
      <form class="filters" method="get" action="/tasks">
        <div><label>项目</label><select name="project_id"><option value="">全部项目</option>${options}</select></div>
        <div><label>状态</label><select name="status">${statuses}</select></div>
        <div><label>从</label><input type="date" name="from" value="${attr(query.from || "")}"></div>
        <div><label>到</label><input type="date" name="to" value="${attr(query.to || "")}"></div>
        <div class="filter-actions">
          <button type="submit">筛选</button>
          <a class="btn ghost" href="/tasks">重置</a>
        </div>
      </form>
      <div class="card">${taskTable(items, names, { selectable: true, query, total, limit, offset, range, hasFilter })}</div>`,
  });
}

export function taskDetailPage(
  email: string,
  task: TaskRecord,
  projectName: string,
  timeline: { attempts: DeliveryAttemptRecord[]; deadLetters: DeadLetterRecord[] } = { attempts: [], deadLetters: [] },
): string {
  const details = (task.data?.details || [])
    .map(
      (d) => `<tr>
        <td>${esc(d.name)}</td>
        <td class="mono">${esc(d.id)}</td>
        <td><span class="badge ${d.status}">${esc(d.status)}</span></td>
        <td>${esc(d.error || d.message || "")}</td>
      </tr>`,
    )
    .join("");
  const attemptRows = timeline.attempts
    .map(
      (attempt) =>
        `<tr><td>${esc(fmtTime(attempt.createdAt))}</td><td>${esc(attempt.channel)}</td><td>${attempt.attempt}</td><td><span class="badge ${attempt.status}">${esc(attempt.status)}</span></td><td>${attempt.latencyMs}ms</td><td>${esc(attempt.nextRunAt ? fmtTime(attempt.nextRunAt) : "—")}</td><td>${esc(attempt.error || "")}</td></tr>`,
    )
    .join("");
  const deadRows = timeline.deadLetters
    .map(
      (dead) =>
        `<tr><td>${esc(fmtTime(dead.createdAt))}</td><td>${esc(dead.channel)}</td><td>${dead.attempt}</td><td>${esc(dead.reason)}</td></tr>`,
    )
    .join("");

  return layout({
    title: task.title,
    email,
    active: "/tasks",
    body: `
      <div class="page-head">
        <div>
          <p class="back"><a href="/tasks">返回任务</a></p>
          <h1>${esc(task.title)}</h1>
          <p class="sub">${esc(projectName)} · ${esc(task.source)} · ${esc(fmtTime(task.createdAt))}</p>
        </div>
        <div class="statline">
          <span>级别 <b>${esc(task.level)}</b></span>
          <span>发送 <b>${esc(task.sendStatus)}</b></span>
          <span>邮件 <b>${esc(task.emailStatus || "无")}</b></span>
          <span>Telegram <b>${esc(task.telegramStatus || "无")}</b></span>
          <form method="post" action="/api/tasks/${task.id}/resend">
            <button class="ghost" type="submit">手动重发</button>
          </form>
          <form method="post" action="/api/tasks/${task.id}" onsubmit="return confirm('确定删除这条任务？删除后不可恢复。')">
            <button class="danger" type="submit">删除任务</button>
          </form>
        </div>
      </div>
      <div class="card mb">
        <p>${esc(task.content)}</p>
        ${task.error ? `<div class="flash" role="alert">${esc(task.error)}</div>` : ""}
        <div class="mono">email id: ${esc(task.emailMessageId || "无")}<br>telegram id: ${esc(task.telegramMessageId || "无")}</div>
      </div>
      <div class="card">
        <strong>账号明细</strong>
        ${
          details
            ? `<table><thead><tr><th>账号</th><th>ID</th><th>状态</th><th>说明</th></tr></thead><tbody>${details}</tbody></table>`
            : `<div class="empty">这次上报没有账号明细。</div>`
        }
      </div>
      <div class="card mb">
        <strong>重试时间线</strong>
        ${attemptRows ? `<table><thead><tr><th>时间</th><th>通道</th><th>尝试</th><th>状态</th><th>耗时</th><th>下次执行</th><th>错误</th></tr></thead><tbody>${attemptRows}</tbody></table>` : `<div class="empty">还没有投递尝试记录。</div>`}
      </div>
      <div class="card">
        <strong>死信原因</strong>
        ${deadRows ? `<table><thead><tr><th>时间</th><th>通道</th><th>尝试</th><th>原因</th></tr></thead><tbody>${deadRows}</tbody></table>` : `<div class="empty">该任务没有死信记录。</div>`}
      </div>`,
  });
}

export function settingsPage(
  email: string,
  settings: PublicSettings,
  flash?: { kind: "ok" | "err"; text: string },
  extras?: { notifyUrl: string },
): string {
  const banner = flash ? `<div class="${flash.kind === "ok" ? "okflash" : "badflash"}">${esc(flash.text)}</div>` : "";
  const notifyUrl = extras?.notifyUrl || "";
  return layout({
    title: "设置",
    email,
    active: "/settings",
    body: `
      <h1>系统设置</h1>
      <p class="sub">统一配置 12 个通知通道。项目页控制通道开关，密钥只以掩码展示，留空不会覆盖已保存值。</p>
      ${banner}
      <div class="card mb">
        <form method="post" action="/api/settings">
          <div class="inline-host">
            <div class="field">
              <label>对外域名</label>
              <input name="public_host" value="${attr(settings.publicHost)}" placeholder="notify.example.com" autocomplete="off">
            </div>
            ${
              notifyUrl
                ? `<div class="field">
                    <label>NOTIFY_URL 预览</label>
                    <div class="copyrow">
                      <div class="keybox mono">${esc(notifyUrl)}</div>
                      <button type="button" class="ghost" data-copy="${attr(notifyUrl)}">复制</button>
                    </div>
                  </div>`
                : ""
            }
            <button type="submit">保存域名</button>
          </div>
          <p class="hint after">只填域名，例如 <span class="mono">notify.example.com</span>，会补成 <span class="mono">https://域名/api/notify</span>。留空则用当前访问地址。</p>
        </form>
      </div>
      <div class="settings-grid">
        <div class="card">
          <strong>邮件 SMTP</strong>
          <p class="hint">${settings.smtpReady ? "已配置，上报会真发邮件。" : "未配齐 Host / 用户 / 密码时走 mock。"} 只发到 To，请求方改不了。</p>
          <form method="post" action="/api/settings">
            <div class="cred-grid">
              <div class="field"><label>Host</label><input name="smtp_host" value="${attr(settings.smtp.host)}" placeholder="smtp.example.com" autocomplete="off"></div>
              <div class="field"><label>Port</label>
                <select name="smtp_port">
                  ${["587", "465", "2525"].map((p) => `<option value="${p}" ${settings.smtp.port === p ? "selected" : ""}>${p}</option>`).join("")}
                </select>
              </div>
              <div class="field"><label>用户名</label><input name="smtp_user" value="${attr(settings.smtp.user)}" autocomplete="off"></div>
              <div class="field"><label>密码 ${settings.smtp.passwordSet ? `<span class="mono">已保存 ${esc(settings.smtp.password)}</span>` : ""}</label>
                <input name="smtp_password" type="password" autocomplete="new-password" placeholder="${settings.smtp.passwordSet ? "留空则不修改" : "SMTP 密码"}">
              </div>
            </div>
            <div class="field"><label>From</label><input name="smtp_from" value="${attr(settings.smtp.from)}" placeholder="Notify Gateway <notify@example.com>"></div>
            <div class="field"><label>To（固定收件人）</label><input name="smtp_to" type="email" value="${attr(settings.smtp.to)}" placeholder="you@example.com"></div>
            <label class="chk gap"><input type="checkbox" name="clear_smtp_password" value="1"> 清除已保存的密码</label>
            <div class="row">
              <button type="submit">保存邮件设置</button>
              <button class="ghost" type="submit" formaction="/api/settings/test-email">发送测试邮件</button>
            </div>
          </form>
        </div>
        <div class="card">
          <strong>Telegram</strong>
          <p class="hint">${settings.telegramReady ? "已配置，上报会真发 Telegram。" : "未配齐 Token / Chat ID 时走 mock。"}</p>
          <form method="post" action="/api/settings">
            <div class="field"><label>Bot Token ${settings.telegram.tokenSet ? `<span class="mono">已保存 ${esc(settings.telegram.botToken)}</span>` : ""}</label>
              <input name="telegram_bot_token" type="password" autocomplete="new-password" placeholder="${settings.telegram.tokenSet ? "留空则不修改" : "123456:AA..."}">
            </div>
            <div class="field"><label>Chat ID</label><input name="telegram_chat_id" value="${attr(settings.telegram.chatId)}" placeholder="123456789"></div>
            <label class="chk gap"><input type="checkbox" name="clear_telegram_token" value="1"> 清除已保存的 Token</label>
            <div class="row">
              <button type="submit">保存 Telegram 设置</button>
              <button class="ghost" type="submit" formaction="/api/settings/test-telegram">发送测试消息</button>
            </div>
          </form>
        </div>
        ${EXTENDED_CHANNELS.map((channel) => integrationSettingsCard(channel, settings.integrations[channel])).join("")}
      </div>`,
  });
}

function integrationSettingsCard(channel: ExtendedChannel, settings: PublicIntegration): string {
  const fields = CHANNEL_SETTING_FIELDS[channel].map((field) => integrationField(channel, field, settings)).join("");
  return `<div class="card" id="settings-${channel}">
    <strong>${esc(CHANNEL_LABELS[channel])}</strong>
    <p class="hint">${settings.ready ? "配置完整，上报会真实发送。" : "未配齐必填项时走 mock，不会向外部服务发请求。"}</p>
    <form method="post" action="/api/settings">
      ${fields}
      <div class="row">
        <button type="submit">保存${esc(CHANNEL_LABELS[channel])}设置</button>
        <button class="ghost" type="submit" formaction="/api/settings/test-${channel}">发送测试消息</button>
      </div>
    </form>
  </div>`;
}

function integrationField(channel: ExtendedChannel, field: SettingField, settings: PublicIntegration): string {
  const name = `${channel}_${field.key}`;
  const value = settings.fields[field.key] || "";
  const masked = settings.secretSet[field.key] ? `<span class="mono">已保存 ${esc(value)}</span>` : "";
  const label = `<label>${esc(field.label)} ${masked}</label>`;
  const placeholder = field.secret && settings.secretSet[field.key] ? "留空则不修改" : field.placeholder || "";
  let input: string;
  if (field.kind === "select") {
    const options = (field.options || [])
      .map(
        (option) =>
          `<option value="${attr(option.value)}" ${value === option.value ? "selected" : ""}>${esc(option.label)}</option>`,
      )
      .join("");
    input = `<select name="${attr(name)}">${options}</select>`;
  } else if (field.kind === "textarea") {
    input = `<textarea name="${attr(name)}" rows="4" placeholder="${attr(placeholder)}" autocomplete="off">${field.secret ? "" : esc(value)}</textarea>`;
  } else {
    input = `<input name="${attr(name)}" type="${field.kind === "password" ? "password" : "text"}" value="${field.secret ? "" : attr(value)}" placeholder="${attr(placeholder)}" autocomplete="${field.secret ? "new-password" : "off"}">`;
  }
  const clear = field.secret
    ? `<label class="chk gap"><input type="checkbox" name="clear_${attr(name)}" value="1"> 清除已保存的${esc(field.label)}</label>`
    : "";
  return `<div class="field">${label}${input}</div>${clear}`;
}

function channelCheckboxes(selected: Channel[]): string {
  return CHANNELS.map(
    (channel) =>
      `<label class="chk"><input type="checkbox" name="channel_${channel}" value="1" ${selected.includes(channel) ? "checked" : ""}> ${esc(CHANNEL_LABELS[channel])}</label>`,
  ).join("");
}

function scopeCheckboxes(selected: Project["scopes"]): string {
  return API_SCOPES.map(
    (scope) =>
      `<label class="chk"><input type="checkbox" name="scope_${scope.replace(":", "_")}" value="1" ${selected.includes(scope) ? "checked" : ""}> ${scope}</label>`,
  ).join("");
}

function taskQueryParams(query: {
  projectId?: string;
  status?: string;
  from?: string;
  to?: string;
  offset?: number;
}): URLSearchParams {
  const qs = new URLSearchParams();
  if (query.projectId) qs.set("project_id", query.projectId);
  if (query.status) qs.set("status", query.status);
  if (query.from) qs.set("from", query.from);
  if (query.to) qs.set("to", query.to);
  if (query.offset && query.offset > 0) qs.set("offset", String(query.offset));
  return qs;
}

function taskFilterHiddens(query: {
  projectId?: string;
  status?: string;
  from?: string;
  to?: string;
  offset?: number;
}): string {
  const pairs: Array<[string, string | undefined]> = [
    ["project_id", query.projectId],
    ["status", query.status],
    ["from", query.from],
    ["to", query.to],
    ["offset", query.offset && query.offset > 0 ? String(query.offset) : undefined],
  ];
  return pairs
    .filter(([, value]) => value)
    .map(([name, value]) => `<input type="hidden" name="${name}" value="${attr(value)}">`)
    .join("");
}

function taskTable(
  items: TaskRecord[],
  names: Record<string, string>,
  opts?: {
    selectable?: boolean;
    query?: { projectId?: string; status?: string; from?: string; to?: string; offset?: number };
    total?: number;
    limit?: number;
    offset?: number;
    range?: string;
    hasFilter?: boolean;
  },
): string {
  if (!opts?.selectable) {
    if (!items.length) return `<div class="empty">没有匹配的任务。</div>`;
    return `<table><thead><tr><th>标题</th><th>项目</th><th>级别</th><th>发送</th><th>账号</th><th>时间</th></tr></thead><tbody>${taskRows(items, names)}</tbody></table>`;
  }

  const query = opts.query || {};
  const hiddens = taskFilterHiddens(query);
  const total = opts.total || 0;
  const wipeLabel = opts.hasFilter ? `删除筛选结果（${total}）` : `删除全部任务（${total}）`;
  const wipeConfirm = opts.hasFilter
    ? `确定删除当前筛选条件下的全部 ${total} 条任务？删除后不可恢复。`
    : `当前没有筛选条件，确定删除全部 ${total} 条任务？删除后不可恢复。`;
  const toolbar = `
    <div class="task-toolbar">
      <form id="task-bulk" class="task-toolbar-form" method="post" action="/api/tasks/delete" onsubmit="return confirmTaskBulk()">
        ${hiddens}
        <span class="count">已选 <b id="task-selected-count">0</b> / ${items.length} 条</span>
        <button class="danger" type="submit">删除所选</button>
        <p id="task-bulk-note" class="form-note" role="status"></p>
      </form>
      <form class="task-toolbar-form" method="post" action="/api/tasks/delete-filtered" onsubmit="return confirm('${wipeConfirm}')">
        ${taskFilterHiddens({ ...query, offset: undefined })}
        <button class="ghost" type="submit" ${total ? "" : "disabled"}>${esc(wipeLabel)}</button>
      </form>
    </div>`;

  const pager = taskPager(query, total, opts.limit || 50, opts.offset || 0, opts.range || "0");
  const rowForms = items
    .map(
      (t) =>
        `<form id="del-task-${t.id}" method="post" action="/api/tasks/${t.id}" onsubmit="return confirm('确定删除这条任务？删除后不可恢复。')">${hiddens}</form>`,
    )
    .join("");

  if (!items.length) {
    return `${toolbar}<div class="empty">没有匹配的任务。</div>${pager}`;
  }

  const rows = items
    .map(
      (t) => `<tr>
        <td class="chkcol"><input form="task-bulk" type="checkbox" name="ids" value="${t.id}"></td>
        <td><a href="/tasks/${t.id}">${esc(t.title)}</a></td>
        <td>${esc(names[t.projectId] || t.projectId)}</td>
        <td><span class="badge ${t.level}">${esc(t.level)}</span></td>
        <td><span class="badge ${t.sendStatus}">${esc(t.sendStatus)}</span></td>
        <td>${esc(t.data ? `${t.data.success}/${t.data.total}` : "无")}</td>
        <td>${esc(fmtTime(t.createdAt))}</td>
        <td class="actions"><button class="danger small" type="submit" form="del-task-${t.id}">删除</button></td>
      </tr>`,
    )
    .join("");

  return `${toolbar}
    <table>
      <thead>
        <tr>
          <th class="chkcol"><input id="task-select-all" type="checkbox" aria-label="全选本页"></th>
          <th>标题</th><th>项目</th><th>级别</th><th>发送</th><th>账号</th><th>时间</th><th></th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    ${pager}
    ${rowForms}`;
}

function taskRows(items: TaskRecord[], names: Record<string, string>): string {
  return items
    .map(
      (t) => `<tr>
        <td><a href="/tasks/${t.id}">${esc(t.title)}</a></td>
        <td>${esc(names[t.projectId] || t.projectId)}</td>
        <td><span class="badge ${t.level}">${esc(t.level)}</span></td>
        <td><span class="badge ${t.sendStatus}">${esc(t.sendStatus)}</span></td>
        <td>${esc(t.data ? `${t.data.success}/${t.data.total}` : "无")}</td>
        <td>${esc(fmtTime(t.createdAt))}</td>
      </tr>`,
    )
    .join("");
}

function taskPager(
  query: { projectId?: string; status?: string; from?: string; to?: string },
  total: number,
  limit: number,
  offset: number,
  range: string,
): string {
  if (total <= limit && offset === 0) return "";
  const prev = Math.max(offset - limit, 0);
  const next = offset + limit;
  const prevQs = taskQueryParams({ ...query, offset: prev || undefined });
  const nextQs = taskQueryParams({ ...query, offset: next });
  const prevLink =
    offset > 0
      ? `<a class="btn ghost small" href="/tasks?${prevQs.toString()}">上一页</a>`
      : `<span class="btn ghost small disabled">上一页</span>`;
  const nextLink =
    next < total
      ? `<a class="btn ghost small" href="/tasks?${nextQs.toString()}">下一页</a>`
      : `<span class="btn ghost small disabled">下一页</span>`;
  return `<div class="pager">${prevLink}<span>第 ${range} 条，共 ${total} 条</span>${nextLink}</div>`;
}

function stat(label: string, value: string | number, lead = false): string {
  return `<div class="meter-item${lead ? " meter-lead" : ""}"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
}

function fmtTime(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toISOString().replace("T", " ").slice(0, 19);
}
