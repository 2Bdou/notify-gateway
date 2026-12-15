import { DEFAULT_TEAM_ID, TEAM_ROLES } from "../auth/team";
import type { AuditLog, TeamContext, TeamInvite, TeamMember } from "../auth/team";
import { attr, esc } from "./escape";
import { layout } from "./layout";

export function teamsPage(
  email: string,
  current: TeamContext,
  teams: TeamContext[],
  members: TeamMember[],
  invites: TeamInvite[],
  audits: AuditLog[],
  flash?: { kind: "ok" | "err"; text: string },
): string {
  const teamOptions = teams
    .map(
      (context) =>
        `<option value="${attr(context.team.id)}" ${context.team.id === current.team.id ? "selected" : ""}>${esc(context.team.name)} · ${context.member.role}</option>`,
    )
    .join("");
  const memberRows = members.map((member) => memberRow(current, member)).join("");
  const inviteRows = invites.map((invite) => inviteRow(invite)).join("");
  const auditRows = audits
    .map(
      (audit) =>
        `<tr><td>${esc(audit.createdAt)}</td><td>${esc(audit.actor)}</td><td>${esc(audit.action)}</td><td>${esc(audit.targetType)}</td><td>${esc(audit.targetId || "")}</td><td>${esc(audit.detail || "")}</td></tr>`,
    )
    .join("");
  return layout({
    title: "团队",
    email,
    active: "/teams",
    body: `
      <div class="page-head"><div><h1>${esc(current.team.name)}</h1><p class="sub">当前角色 ${current.member.role}。项目、任务、Webhook 和通道设置均按团队隔离。</p></div></div>
      ${flash ? `<div class="${flash.kind === "ok" ? "okflash" : "badflash"}">${esc(flash.text)}</div>` : ""}
      <div class="settings-grid">
        <div class="card">
          <strong>切换团队</strong>
          <form method="post" action="/api/teams/${attr(current.team.id)}/switch" id="team-switch-form">
            <div class="field"><label>我的团队</label><select name="team_id" onchange="document.getElementById('team-switch-form').action='/api/teams/'+this.value+'/switch'">${teamOptions}</select></div>
            <button type="submit">切换</button>
          </form>
        </div>
        <div class="card">
          <strong>创建团队</strong>
          <form method="post" action="/api/teams"><div class="field"><label>团队名称</label><input name="name" required placeholder="SRE 团队"></div><button type="submit">创建并切换</button></form>
        </div>
        <div class="card">
          <strong>生成邀请链接</strong>
          <form method="post" action="/api/teams/${attr(current.team.id)}/invites">
            <div class="field"><label>邀请角色</label><select name="role"><option value="member">member</option><option value="admin">admin</option><option value="viewer">viewer</option></select></div>
            <button type="submit">生成 7 天有效邀请</button>
          </form>
        </div>
        <div class="card">
          <strong>接受邀请</strong>
          <form method="post" action="/join"><div class="field"><label>邀请码</label><input name="code" required autocomplete="off"></div><button type="submit">加入团队</button></form>
        </div>
      </div>
      <div class="card mb">
        <strong>成员管理</strong>
        <table><thead><tr><th>邮箱</th><th>角色</th><th>加入时间</th><th>操作</th></tr></thead><tbody>${memberRows}</tbody></table>
      </div>
      <div class="card mb">
        <strong>邀请链接</strong>
        ${inviteRows ? `<table><thead><tr><th>邀请码</th><th>角色</th><th>状态</th><th>过期时间</th><th></th></tr></thead><tbody>${inviteRows}</tbody></table>` : `<div class="empty">暂无邀请。</div>`}
      </div>
      <div class="card mb">
        <strong>审计日志</strong>
        ${auditRows ? `<table><thead><tr><th>时间</th><th>操作者</th><th>动作</th><th>对象</th><th>ID</th><th>详情</th></tr></thead><tbody>${auditRows}</tbody></table>` : `<div class="empty">暂无审计日志。</div>`}
      </div>
      ${current.member.role === "owner" && current.team.id !== DEFAULT_TEAM_ID ? `<div class="card"><form method="post" action="/api/teams/${attr(current.team.id)}/delete" onsubmit="return confirm('团队软删除会同时停用团队项目，确定继续？')"><button class="danger" type="submit">软删除当前团队</button></form></div>` : ""}`,
  });
}

export function invitePage(code: string, error?: string): string {
  return layout({
    title: "接受团队邀请",
    body: `<div class="card"><h1>接受团队邀请</h1><p class="sub">登录后接受邀请，将加入对应团队并获得指定角色。</p>${error ? `<div class="flash" role="alert">${esc(error)}</div>` : ""}<form method="post" action="/join"><div class="field"><label>邀请码</label><input name="code" value="${attr(code)}" required autocomplete="off"></div><button type="submit">接受邀请</button></form></div>`,
  });
}

function memberRow(current: TeamContext, member: TeamMember): string {
  const options = TEAM_ROLES.map(
    (role) => `<option value="${role}" ${member.role === role ? "selected" : ""}>${role}</option>`,
  ).join("");
  return `<tr><td>${esc(member.email)}</td><td><form id="member-${attr(member.id)}" method="post" action="/api/teams/${attr(current.team.id)}/members/${attr(member.id)}"><select name="role">${options}</select></form></td><td>${esc(member.createdAt)}</td><td><div class="row"><button class="small" type="submit" form="member-${attr(member.id)}">保存角色</button><button class="danger small" type="submit" form="member-${attr(member.id)}" name="_method" value="DELETE" onclick="return confirm('确定移除该成员？')">移除</button></div></td></tr>`;
}

function inviteRow(invite: TeamInvite): string {
  const status = invite.revokedAt ? "已撤销" : invite.usedAt ? `已使用 ${invite.usedBy || ""}` : "待使用";
  return `<tr><td class="mono">${esc(invite.code)}</td><td>${esc(invite.role)}</td><td>${esc(status)}</td><td>${esc(invite.expiresAt)}</td><td>${!invite.revokedAt && !invite.usedAt ? `<form method="post" action="/api/teams/${attr(invite.teamId)}/invites/${attr(invite.id)}/revoke"><button class="danger small" type="submit">撤销</button></form>` : ""}</td></tr>`;
}
