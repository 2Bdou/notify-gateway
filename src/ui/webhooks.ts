import { WEBHOOK_PROVIDERS } from "../webhooks/types";
import type { WebhookEndpoint } from "../webhooks/types";
import type { Project } from "../types";
import { attr, esc } from "./escape";
import { layout } from "./layout";

export function webhooksPage(
  email: string,
  endpoints: WebhookEndpoint[],
  projects: Project[],
  flash?: { kind: "ok" | "err"; text: string },
): string {
  const projectOptions = projects
    .map((project) => `<option value="${attr(project.id)}">${esc(project.name)}</option>`)
    .join("");
  const providerOptions = WEBHOOK_PROVIDERS.map((provider) => `<option value="${provider}">${provider}</option>`).join(
    "",
  );
  const cards = endpoints.map((endpoint) => endpointCard(endpoint, projects)).join("");
  return layout({
    title: "Webhook",
    email,
    active: "/webhooks",
    body: `
      <div class="page-head"><div><h1>Webhook</h1><p class="sub">统一接收入站事件，独立限流并转换为标准通知。密钥只在新建时完整显示一次。</p></div></div>
      ${flash ? `<div class="${flash.kind === "ok" ? "okflash" : "badflash"}">${esc(flash.text)}</div>` : ""}
      <div class="card mb">
        <strong>新建 Webhook</strong>
        <form method="post" action="/api/webhooks">
          <div class="cred-grid">
            <div class="field"><label>名称</label><input name="name" required placeholder="GitHub 主仓库"></div>
            <div class="field"><label>项目</label><select name="project_id" required>${projectOptions}</select></div>
            <div class="field"><label>Provider</label><select name="provider">${providerOptions}</select></div>
            <div class="field"><label>签名密钥（留空自动生成）</label><input name="secret" type="password" autocomplete="new-password"></div>
          </div>
          <div class="cred-grid">
            <div class="field"><label>Header 映射（JSON）</label><textarea name="header_map" rows="3" placeholder='{"source":"X-Source"}'></textarea></div>
            <div class="field"><label>Body JSONPath 映射（JSON）</label><textarea name="body_map" rows="3" placeholder='{"title":"$.repository.full_name","content":"$.head_commit.message"}'></textarea></div>
          </div>
          <label class="chk gap"><input type="checkbox" name="enabled" value="1" checked> 启用</label>
          <button type="submit" ${projects.length ? "" : "disabled"}>创建 Webhook</button>
        </form>
      </div>
      ${cards || `<div class="card"><div class="empty">还没有 Webhook。先创建项目，再配置入站端点。</div></div>`}`,
  });
}

function endpointCard(endpoint: WebhookEndpoint, projects: Project[]): string {
  const projectName = projects.find((project) => project.id === endpoint.projectId)?.name || endpoint.projectId;
  return `<div class="card mb">
    <div class="section-head flush"><div><strong>${esc(endpoint.name)}</strong><p class="hint">${esc(endpoint.provider)} · ${esc(projectName)} · ${endpoint.enabled ? "启用" : "停用"}</p></div><span class="badge ${endpoint.enabled ? "success" : "failed"}">${endpoint.enabled ? "enabled" : "disabled"}</span></div>
    <div class="copyrow"><div class="keybox mono">/webhook/${esc(endpoint.provider)}/${esc(endpoint.id)}</div><button type="button" class="ghost" data-copy="/webhook/${attr(endpoint.provider)}/${attr(endpoint.id)}">复制路径</button></div>
    <form method="post" action="/api/webhooks/${attr(endpoint.id)}">
      <div class="cred-grid">
        <div class="field"><label>名称</label><input name="name" value="${attr(endpoint.name)}" required></div>
        <div class="field"><label>签名密钥（${esc(endpoint.secret)}）</label><input name="secret" type="password" placeholder="留空则不修改" autocomplete="new-password"></div>
      </div>
      <div class="cred-grid">
        <div class="field"><label>Header 映射</label><textarea name="header_map" rows="3">${esc(JSON.stringify(endpoint.headerMap))}</textarea></div>
        <div class="field"><label>Body JSONPath 映射</label><textarea name="body_map" rows="3">${esc(JSON.stringify(endpoint.bodyMap))}</textarea></div>
      </div>
      <label class="chk gap"><input type="checkbox" name="enabled" value="1" ${endpoint.enabled ? "checked" : ""}> 启用</label>
      <label class="chk gap"><input type="checkbox" name="clear_secret" value="1"> 清除签名密钥（允许无签名请求）</label>
      <div class="row"><button type="submit">保存</button><button class="ghost" type="submit" formaction="/api/webhooks/${attr(endpoint.id)}/test">发送测试</button><button class="danger" type="submit" name="_method" value="DELETE" onclick="return confirm('确定删除该 Webhook？')">删除</button></div>
    </form>
  </div>`;
}
