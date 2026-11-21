import { Hono } from "hono";
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { adminCount, attachSessionCookie, clearSessionCookie, createAdmin, loginAdmin, readSession } from "./auth";
import {
  API_SCOPES,
  acceptTeamInvite,
  createTeam,
  createTeamInvite,
  ensureTeamContext,
  getTeamMembership,
  hasPermission,
  isApiScope,
  isTeamRole,
  listAuditLogs,
  listTeamInvites,
  listTeamMembers,
  listTeamsForUser,
  recordAudit,
  removeTeamMember,
  revokeTeamInvite,
  softDeleteTeam,
  updateTeamMemberRole,
} from "./auth/team";
import type { ApiScope, TeamContext } from "./auth/team";
import { runAllAlertChecks } from "./metrics/alerts";
import { dashboardMetrics, prometheusMetrics } from "./metrics/collector";
import { handleNotify } from "./notify";
import {
  createProject,
  getProject,
  listProjects,
  publicProject,
  regenerateKey,
  softDeleteProject,
  updateProject,
  updateProjectTemplate,
} from "./projects";
import { processDueBatches } from "./scheduler/batch";
import { handleScheduledQueue, processDueSchedules, resendTask } from "./scheduler/delayed";
import { deadLettersForTask, deliveryAttemptsForTask } from "./scheduler/retry";
import { ensureSchema } from "./schema";
import {
  TASK_DELETE_MAX,
  TASK_EXPORT_MAX,
  TASK_PAGE_SIZE,
  deleteTask,
  deleteTasks,
  deleteTasksMatching,
  getTask,
  listTasks,
  overviewStats,
  parseTaskIds,
  projectStats,
  tasksToCsv,
} from "./tasks";
import type { Channel, Env, SendStatus } from "./types";
import { assertProjectId, assertTaskId, parseIsoDate } from "./validate";
import { CHANNEL_LABELS, CHANNELS, isChannel, sendChannel, validateChannelConfig } from "./channels/registry";
import { buildNotifyUrl } from "./notify-url";
import { validateTemplate } from "./template/engine";
import { handleInboundWebhook, testWebhookEndpoint } from "./webhooks/router";
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  getWebhookEndpoint,
  listWebhookEndpoints,
  publicWebhookEndpoint,
  updateWebhookEndpoint,
} from "./webhooks/store";
import { isWebhookProvider } from "./webhooks/types";
import { webhooksPage } from "./ui/webhooks";
import { invitePage, teamsPage } from "./ui/teams";
import { metricsPage } from "./ui/metrics";
import {
  applySettingsPatch,
  emptyStored,
  loadStoredSettings,
  patchFromBody,
  publicSettings,
  resolveChannelConfig,
  saveStoredSettings,
  testPayload,
  validateSettingsPatch,
} from "./settings";
import {
  dashboardPage,
  loginPage,
  notFoundPage,
  projectDetailPage,
  projectsPage,
  settingsPage,
  setupPage,
  taskDetailPage,
  tasksPage,
} from "./ui/pages";

type App = { Bindings: Env; Variables: { team: TeamContext } };

const app = new Hono<App>();

app.use("*", async (c, next) => {
  await ensureSchema(c.env.DB);
  await next();
});

app.get("/health", async (c) => {
  let kv = false;
  let d1 = false;
  try {
    await c.env.NOTIFY_KV.put("health:ping", "1", { expirationTtl: 60 });
    kv = (await c.env.NOTIFY_KV.get("health:ping")) === "1";
  } catch {
    kv = false;
  }
  try {
    await c.env.DB.prepare("SELECT 1 as ok").first();
    d1 = true;
  } catch {
    d1 = false;
  }
  const channels = resolveChannelConfig(await loadStoredSettings(c.env), c.env);
  return c.json({
    ok: kv && d1,
    service: "notify-gateway",
    version: "0.1.1",
    kv,
    d1,
    smtpConfigured: channels.smtpReady,
    telegramConfigured: channels.telegramReady,
    channels: Object.fromEntries(
      CHANNELS.map((channel) => [channel, { configured: validateChannelConfig(channel, channels).ok }]),
    ),
  });
});

app.get("/metrics", async (c) => {
  const configured = c.env.METRICS_TOKEN;
  if (configured && c.req.header("Authorization") !== `Bearer ${configured}`) {
    return c.json({ success: false, error: "unauthorized" }, 401);
  }
  const body = await prometheusMetrics(c.env, c.req.query("team"));
  return new Response(body, { headers: { "Content-Type": "text/plain; version=0.0.4; charset=utf-8" } });
});

app.post("/api/notify", async (c) => {
  return handleNotify(c.env, c.req.raw);
});

app.post("/webhook/:provider", async (c) => handleInboundWebhook(c.env, c.req.raw, c.req.param("provider")));
app.post("/webhook/:provider/:endpointId", async (c) =>
  handleInboundWebhook(c.env, c.req.raw, c.req.param("provider"), c.req.param("endpointId")),
);

app.get("/", async (c) => {
  const n = await adminCount(c.env);
  if (n === 0) return c.redirect("/setup");
  const session = await readSession(c);
  return c.redirect(session ? "/dashboard" : "/login");
});

app.get("/setup", async (c) => {
  if ((await adminCount(c.env)) > 0) return c.redirect("/login");
  return c.html(setupPage());
});

app.post("/api/setup", async (c) => {
  if ((await adminCount(c.env)) > 0) return c.redirect("/login");
  const body = await readBody(c);
  const result = await createAdmin(c.env, str(body.email), str(body.password));
  if (!result.ok) return c.html(setupPage({ error: result.error }), 400);
  const login = await loginAdmin(c.env, result.email, str(body.password));
  if (login.ok) attachSessionCookie(c, login.token);
  return c.redirect("/dashboard");
});

app.get("/login", async (c) => {
  if ((await adminCount(c.env)) === 0) return c.redirect("/setup");
  if (await readSession(c)) return c.redirect("/dashboard");
  return c.html(loginPage({ next: c.req.query("next") || "/dashboard" }));
});

app.post("/api/auth/login", async (c) => {
  const body = await readBody(c);
  const result = await loginAdmin(c.env, str(body.email), str(body.password));
  if (!result.ok) {
    if (wantsHtml(c)) return c.html(loginPage({ error: result.error }), 401);
    return c.json({ success: false, error: result.error }, 401);
  }
  attachSessionCookie(c, result.token);
  if (wantsHtml(c)) return c.redirect(safeNext(str(body.next)));
  return c.json({ success: true, token: result.token, email: result.email });
});

app.post("/api/auth/logout", async (c) => {
  clearSessionCookie(c);
  if (wantsHtml(c)) return c.redirect("/login");
  return c.json({ success: true });
});

app.get("/join", async (c) => {
  const session = await readSession(c);
  if (!session) return c.redirect(`/login?next=${encodeURIComponent(c.req.url)}`);
  return c.html(invitePage(c.req.query("code") || ""));
});

app.post("/join", async (c) => {
  const session = await readSession(c);
  if (!session) return c.redirect(`/login?next=${encodeURIComponent(c.req.url)}`);
  const body = await readBody(c);
  const context = await acceptTeamInvite(c.env, str(body.code), session.email);
  if (!context) return c.html(invitePage(str(body.code), "邀请无效、已使用、已撤销或已过期"), 400);
  setCookie(c, "ng_team", context.team.id, {
    httpOnly: true,
    sameSite: "Lax",
    secure: new URL(c.req.url).protocol === "https:",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return c.redirect("/teams");
});

app.use("/monitoring", requireAdmin);
app.use("/api/metrics", requireAdmin);
app.use("/dashboard", requireAdmin);
app.use("/projects", requireAdmin);
app.use("/projects/*", requireAdmin);
app.use("/tasks", requireAdmin);
app.use("/tasks/*", requireAdmin);
app.use("/settings", requireAdmin);
app.use("/webhooks", requireAdmin);
app.use("/webhooks/*", requireAdmin);
app.use("/teams", requireAdmin);
app.use("/teams/*", requireAdmin);
app.use("/api/teams", requireAdmin);
app.use("/api/teams/*", requireAdmin);
app.use("/api/webhooks", requireAdmin);
app.use("/api/webhooks/*", requireAdmin);
app.use("/api/projects", requireAdmin);
app.use("/api/projects/*", requireAdmin);
app.use("/api/tasks", requireAdmin);
app.use("/api/tasks/*", requireAdmin);
app.use("/api/settings", requireAdmin);
app.use("/api/settings/*", requireAdmin);

app.get("/monitoring", async (c) => {
  const session = (await readSession(c))!;
  const metrics = await dashboardMetrics(c.env, c.get("team").team.id);
  return c.html(metricsPage(session.email, metrics));
});

app.get("/api/metrics", async (c) => {
  const rawHours = Number(c.req.query("hours") || 24);
  const hours = Number.isFinite(rawHours) ? Math.min(168, Math.max(1, Math.floor(rawHours))) : 24;
  return c.json(await dashboardMetrics(c.env, c.get("team").team.id, hours));
});

app.get("/dashboard", async (c) => {
  const session = (await readSession(c))!;
  const [stats, recent, projects] = await Promise.all([
    overviewStats(c.env),
    listTasks(c.env, { limit: 8 }),
    listProjects(c.env),
  ]);
  return c.html(dashboardPage(session.email, stats, recent.items, nameMap(projects)));
});

app.get("/projects", async (c) => {
  const session = (await readSession(c))!;
  const projects = await listProjects(c.env);
  return c.html(projectsPage(session.email, projects, c.req.query("flash")));
});

app.get("/teams", async (c) => renderTeamsPage(c));

app.get("/api/teams", async (c) => {
  const teams = await listTeamsForUser(c.env, (await readSession(c))!.email);
  return c.json({ success: true, items: teams, currentTeamId: c.get("team").team.id });
});

app.post("/api/teams", async (c) => {
  const denied = requirePermission(c, "settings:manage");
  if (denied) return denied;
  const body = await readBody(c);
  const name = str(body.name);
  if (!name) return fail(c, "name is required", 400);
  const context = await createTeam(c.env, name, (await readSession(c))!.email);
  setTeamCookie(c, context.team.id);
  c.set("team", context);
  c.env.TEAM_ID = context.team.id;
  if (wantsHtml(c)) return renderTeamsPage(c, { kind: "ok", text: `团队 ${name} 已创建并切换。` });
  return c.json({ success: true, item: context }, 201);
});

app.post("/api/teams/:id/switch", async (c) => {
  const body = await readBody(c);
  const teamId = str(body.team_id) || c.req.param("id");
  const context = await getTeamMembership(c.env, teamId, (await readSession(c))!.email);
  if (!context) return fail(c, "team membership not found", 404);
  setTeamCookie(c, context.team.id);
  if (wantsHtml(c)) return c.redirect("/teams");
  return c.json({ success: true, item: context });
});

app.post("/api/teams/:id/invites", async (c) => {
  const denied = requireTeamRoute(c) || requirePermission(c, "settings:manage");
  if (denied) return denied;
  const body = await readBody(c);
  const role = str(body.role);
  if (!isTeamRole(role) || role === "owner") return fail(c, "invalid role", 400);
  const invite = await createTeamInvite(c.env, c.get("team").team.id, role, (await readSession(c))!.email);
  const inviteUrl = `${new URL(c.req.url).origin}/join?code=${encodeURIComponent(invite.code)}`;
  if (wantsHtml(c)) return renderTeamsPage(c, { kind: "ok", text: `邀请链接：${inviteUrl}` });
  return c.json({ success: true, item: invite, inviteUrl }, 201);
});

app.post("/api/teams/:id/invites/:inviteId/revoke", async (c) => {
  const denied = requireTeamRoute(c) || requirePermission(c, "settings:manage");
  if (denied) return denied;
  const ok = await revokeTeamInvite(
    c.env,
    c.get("team").team.id,
    c.req.param("inviteId"),
    (await readSession(c))!.email,
  );
  if (!ok) return fail(c, "invite not found", 404);
  if (wantsHtml(c)) return c.redirect("/teams");
  return c.json({ success: true });
});

app.post("/api/teams/:id/members/:memberId", async (c) => {
  const denied = requireTeamRoute(c) || requirePermission(c, "settings:manage");
  if (denied) return denied;
  const body = await readBody(c);
  const email = (await readSession(c))!.email;
  const remove = str(body._method).toUpperCase() === "DELETE" || c.req.method === "DELETE";
  const role = str(body.role);
  if (!remove && !isTeamRole(role)) return fail(c, "invalid role", 400);
  const ok = remove
    ? await removeTeamMember(c.env, c.get("team").team.id, c.req.param("memberId"), email)
    : await updateTeamMemberRole(
        c.env,
        c.get("team").team.id,
        c.req.param("memberId"),
        role as TeamContext["member"]["role"],
        email,
      );
  if (!ok) return fail(c, "member not found or last owner cannot be changed", 400);
  if (wantsHtml(c)) return c.redirect("/teams");
  return c.json({ success: true });
});

app.delete("/api/teams/:id/members/:memberId", async (c) => {
  const denied = requireTeamRoute(c) || requirePermission(c, "settings:manage");
  if (denied) return denied;
  const ok = await removeTeamMember(
    c.env,
    c.get("team").team.id,
    c.req.param("memberId"),
    (await readSession(c))!.email,
  );
  if (!ok) return fail(c, "member not found or last owner cannot be changed", 400);
  return c.json({ success: true });
});

app.post("/api/teams/:id/delete", async (c) => {
  const denied = requireTeamRoute(c);
  if (denied) return denied;
  if (c.get("team").member.role !== "owner") return fail(c, "owner role required", 401);
  const ok = await softDeleteTeam(c.env, c.get("team").team.id, (await readSession(c))!.email);
  if (!ok) return fail(c, "team cannot be deleted", 400);
  const fallback = await ensureTeamContext(c.env, (await readSession(c))!.email);
  setTeamCookie(c, fallback.team.id);
  if (wantsHtml(c)) return c.redirect("/teams");
  return c.json({ success: true });
});

app.get("/api/teams/:id", async (c) => {
  const context = await getTeamMembership(c.env, c.req.param("id"), (await readSession(c))!.email);
  if (!context) return fail(c, "team membership not found", 404);
  const [members, invites, audits] = await Promise.all([
    listTeamMembers(c.env, context.team.id),
    listTeamInvites(c.env, context.team.id),
    listAuditLogs(c.env, context.team.id),
  ]);
  return c.json({ success: true, item: context, members, invites, audits });
});

app.get("/webhooks", async (c) => {
  const session = (await readSession(c))!;
  const [endpoints, projects] = await Promise.all([listWebhookEndpoints(c.env), listProjects(c.env)]);
  const flash = settingsFlash(c.req.query("ok"), c.req.query("err"));
  return c.html(webhooksPage(session.email, endpoints.map(publicWebhookEndpoint), projects, flash));
});

app.get("/projects/:id", async (c) => {
  const id = c.req.param("id");
  if (!assertProjectId(id)) return c.html(notFoundPage((await readSession(c))?.email), 404);
  const project = await getProject(c.env, id);
  if (!project) return c.html(notFoundPage((await readSession(c))?.email), 404);
  const session = (await readSession(c))!;
  const stats = await projectStats(c.env, id);
  return c.html(
    projectDetailPage(session.email, project, stats, {
      revealedKey: c.req.query("key") || undefined,
      notifyUrl: await notifyUrlFrom(c),
    }),
  );
});

app.get("/tasks", async (c) => {
  const session = (await readSession(c))!;
  const filter = parseTaskFilter(c);
  const [result, projects] = await Promise.all([listTasks(c.env, filter), listProjects(c.env)]);
  return c.html(
    tasksPage(
      session.email,
      result.items,
      nameMap(projects),
      projects,
      {
        projectId: filter.projectId,
        status: filter.status,
        from: c.req.query("from") || "",
        to: c.req.query("to") || "",
        offset: filter.offset,
        limit: filter.limit,
      },
      result.total,
      settingsFlash(c.req.query("ok"), c.req.query("err")),
    ),
  );
});

app.get("/tasks/:id", async (c) => {
  const id = c.req.param("id");
  if (!assertTaskId(id)) return c.html(notFoundPage((await readSession(c))?.email), 404);
  const task = await getTask(c.env, Number(id));
  if (!task) return c.html(notFoundPage((await readSession(c))?.email), 404);
  const [project, attempts, deadLetters] = await Promise.all([
    getProject(c.env, task.projectId, true),
    deliveryAttemptsForTask(c.env, task.id),
    deadLettersForTask(c.env, task.id),
  ]);
  const session = (await readSession(c))!;
  return c.html(taskDetailPage(session.email, task, project?.name || task.projectId, { attempts, deadLetters }));
});

async function saveSettingsHandler(c: Context<App>) {
  const denied = requirePermission(c, "settings:manage");
  if (denied) return denied;
  const session = (await readSession(c))!;
  const stored = (await loadStoredSettings(c.env)) || emptyStored();
  const patch = patchFromBody(await readBody(c));
  patch.updatedBy = session.email;
  const invalid = validateSettingsPatch(patch);
  if (invalid) {
    if (wantsHtml(c)) return c.redirect(`/settings?err=${encodeURIComponent(invalid)}`);
    return c.json({ success: false, error: invalid }, 400);
  }
  const next = applySettingsPatch(stored, patch);
  await saveStoredSettings(c.env, next);
  await recordAudit(c.env, c.get("team").team.id, session.email, "settings.update", "settings", "channels");
  const item = {
    ...publicSettings(next, c.env),
    notifyUrl: buildNotifyUrl(next.publicHost, new URL(c.req.url).origin),
  };
  if (wantsHtml(c)) return c.redirect("/settings?ok=" + encodeURIComponent("通道设置已保存。"));
  return c.json({ success: true, item });
}

async function testChannelHandler(c: Context<App>, channel: Channel) {
  const denied = requirePermission(c, "settings:manage");
  if (denied) return denied;
  const stored = (await loadStoredSettings(c.env)) || emptyStored();
  const patch = patchFromBody(await readBody(c));
  const invalid = validateSettingsPatch(patch);
  if (invalid) {
    if (wantsHtml(c)) return c.redirect(`/settings?err=${encodeURIComponent(invalid)}`);
    return c.json({ success: false, error: invalid }, 400);
  }
  const merged = applySettingsPatch(stored, patch);
  const config = resolveChannelConfig(merged, c.env);
  const payload = testPayload(channel);
  const result = await sendChannel(channel, config, payload);
  const text = result.mock
    ? `${CHANNEL_LABELS[channel]} 未配齐，已走 mock（${result.messageId}）`
    : result.status === "sent"
      ? `测试已发送（${result.messageId || "ok"}）`
      : `测试失败：${result.error || result.status}`;
  if (wantsHtml(c)) {
    const q = result.status === "sent" ? "ok" : "err";
    return c.redirect(`/settings?${q}=${encodeURIComponent(text)}`);
  }
  return c.json({
    success: result.status === "sent",
    mock: result.mock || false,
    result,
  });
}

function settingsFlash(ok?: string, err?: string): { kind: "ok" | "err"; text: string } | undefined {
  if (err) return { kind: "err", text: err };
  if (ok) return { kind: "ok", text: ok };
  return undefined;
}

app.get("/settings", async (c) => {
  const session = (await readSession(c))!;
  const stored = await loadStoredSettings(c.env);
  const flash = settingsFlash(c.req.query("ok"), c.req.query("err"));
  const notifyUrl = await notifyUrlFrom(c);
  return c.html(settingsPage(session.email, publicSettings(stored, c.env), flash, { notifyUrl }));
});

app.get("/api/settings", async (c) => {
  const stored = await loadStoredSettings(c.env);
  return c.json({
    success: true,
    item: { ...publicSettings(stored, c.env), notifyUrl: await notifyUrlFrom(c) },
  });
});

app.put("/api/settings", saveSettingsHandler);
app.post("/api/settings", saveSettingsHandler);

for (const channel of CHANNELS) {
  app.post(`/api/settings/test-${channel}`, (c) => testChannelHandler(c, channel));
}
app.post("/api/settings/test/:channel", (c) => {
  const channel = c.req.param("channel");
  if (!isChannel(channel)) return c.json({ success: false, error: "unknown channel" }, 404);
  return testChannelHandler(c, channel);
});

app.get("/api/webhooks", async (c) => {
  const items = await listWebhookEndpoints(c.env);
  return c.json({ success: true, items: items.map(publicWebhookEndpoint) });
});

app.post("/api/webhooks", async (c) => {
  const denied = requirePermission(c, "project:write");
  if (denied) return denied;
  const body = await readBody(c);
  const name = str(body.name);
  const projectId = str(body.project_id);
  const provider = str(body.provider);
  if (!name || !assertProjectId(projectId) || !isWebhookProvider(provider))
    return fail(c, "name, project and provider are required", 400);
  const project = await getProject(c.env, projectId);
  if (!project) return fail(c, "project not found", 404);
  let maps: WebhookMaps;
  try {
    maps = webhookMaps(body);
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 400);
  }
  const endpoint = await createWebhookEndpoint(c.env, {
    projectId,
    provider,
    name,
    secret: str(body.secret) || undefined,
    enabled: body.enabled === undefined ? true : truthy(body.enabled),
    ...maps,
  });
  await recordAudit(
    c.env,
    c.get("team").team.id,
    (await readSession(c))!.email,
    "webhook.create",
    "webhook",
    endpoint.id,
    name,
  );
  if (wantsHtml(c)) {
    const [endpoints, projects] = await Promise.all([listWebhookEndpoints(c.env), listProjects(c.env)]);
    return c.html(
      webhooksPage((await readSession(c))!.email, endpoints.map(publicWebhookEndpoint), projects, {
        kind: "ok",
        text: `Webhook 已创建。完整密钥只显示这一次：${endpoint.secret}`,
      }),
      201,
    );
  }
  return c.json({ success: true, item: publicWebhookEndpoint(endpoint), secret: endpoint.secret }, 201);
});

app.put("/api/webhooks/:id", updateWebhookHandler);
app.post("/api/webhooks/:id", async (c) => {
  const body = await readBody(c);
  if (str(body._method).toUpperCase() === "DELETE") return deleteWebhookHandler(c);
  return updateWebhookHandler(c);
});
app.delete("/api/webhooks/:id", deleteWebhookHandler);
app.post("/api/webhooks/:id/test", async (c) => {
  const denied = requirePermission(c, "project:write");
  if (denied) return denied;
  const endpoint = await getWebhookEndpointById(c);
  if (!endpoint) return fail(c, "not found", 404);
  return testWebhookEndpoint(c.env, endpoint);
});

app.get("/api/projects", async (c) => {
  const projects = await listProjects(c.env);
  return c.json({ success: true, items: projects.map((p) => publicProject(p)) });
});

app.post("/api/projects", async (c) => {
  const denied = requirePermission(c, "project:write");
  if (denied) return denied;
  const body = await readBody(c);
  const name = str(body.name);
  if (!name) return fail(c, "name is required", 400);
  const channels = channelsFrom(body);
  const project = await createProject(
    c.env,
    name,
    channels.length ? channels : ["email", "telegram"],
    scopesFrom(body),
  );
  await recordAudit(
    c.env,
    c.get("team").team.id,
    (await readSession(c))!.email,
    "project.create",
    "project",
    project.id,
    name,
  );
  if (wantsHtml(c)) return c.redirect(`/projects/${project.id}?key=${encodeURIComponent(project.apiKey)}`);
  return c.json({ success: true, item: publicProject(project, true), notifyUrl: await notifyUrlFrom(c) }, 201);
});

app.put("/api/projects/:id", updateProjectHandler);
app.post("/api/projects/:id", async (c) => {
  const body = await readBody(c);
  const method = str(body._method).toUpperCase();
  if (method === "DELETE") return deleteProjectHandler(c);
  return updateProjectHandler(c);
});

app.delete("/api/projects/:id", deleteProjectHandler);

app.post("/api/projects/:id/regenerate", async (c) => {
  const denied = requirePermission(c, "project:write");
  if (denied) return denied;
  const id = c.req.param("id");
  if (!assertProjectId(id)) return fail(c, "invalid id", 400);
  const project = await regenerateKey(c.env, id);
  if (!project) return fail(c, "not found", 404);
  if (wantsHtml(c)) return c.redirect(`/projects/${project.id}?key=${encodeURIComponent(project.apiKey)}`);
  return c.json({ success: true, item: publicProject(project, true), notifyUrl: await notifyUrlFrom(c) });
});

app.post("/api/projects/:id/template", async (c) => {
  const denied = requirePermission(c, "project:write");
  if (denied) return denied;
  const id = c.req.param("id");
  if (!assertProjectId(id)) return fail(c, "invalid id", 400);
  const body = await readBody(c);
  const channel = str(body.template_channel);
  if (!isChannel(channel)) return fail(c, "invalid channel", 400);
  const custom = str(body.template_name) === "custom";
  const source = custom ? str(body.template_source) : null;
  if (source !== null) {
    if (source.length > 50_000) return fail(c, "template is too large", 400);
    const validation = validateTemplate(source);
    if (!validation.ok) return fail(c, validation.errors.join("; "), 400);
  }
  const project = await updateProjectTemplate(c.env, id, channel, source);
  if (!project) return fail(c, "not found", 404);
  if (wantsHtml(c)) return c.redirect(`/projects/${project.id}`);
  return c.json({ success: true, item: publicProject(project) });
});

app.get("/api/tasks", async (c) => {
  const result = await listTasks(c.env, parseTaskFilter(c));
  return c.json({ success: true, ...result });
});

app.get("/api/tasks/export", async (c) => {
  const result = await listTasks(c.env, {
    ...parseTaskFilter(c),
    limit: TASK_EXPORT_MAX,
    offset: 0,
    maxLimit: TASK_EXPORT_MAX,
  });
  const projects = await listProjects(c.env);
  const csv = tasksToCsv(result.items, nameMap(projects));
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="notify-logs.csv"',
    },
  });
});

app.post("/api/tasks/delete", async (c) => {
  const denied = requirePermission(c, "project:write");
  if (denied) return denied;
  const body = await readBody(c);
  const ids = parseTaskIds(body.ids ?? body.id);
  if (!ids.length) {
    if (wantsHtml(c)) return c.redirect(tasksRedirect(c, body, undefined, "请先勾选要删除的任务"));
    return c.json({ success: false, error: "ids required" }, 400);
  }
  if (ids.length > TASK_DELETE_MAX) {
    if (wantsHtml(c)) return c.redirect(tasksRedirect(c, body, undefined, `一次最多删除 ${TASK_DELETE_MAX} 条`));
    return c.json({ success: false, error: `at most ${TASK_DELETE_MAX} ids` }, 400);
  }
  const deleted = await deleteTasks(c.env, ids);
  if (wantsHtml(c)) return c.redirect(tasksRedirect(c, body, `已删除 ${deleted} 条任务`));
  return c.json({ success: true, deleted });
});

app.post("/api/tasks/delete-filtered", async (c) => {
  const denied = requirePermission(c, "project:write");
  if (denied) return denied;
  const body = await readBody(c);
  const filter = parseTaskFilter(c, body);
  const deleted = await deleteTasksMatching(c.env, filter);
  if (wantsHtml(c))
    return c.redirect(tasksRedirect(c, body, `已删除筛选结果 ${deleted} 条`, undefined, { dropOffset: true }));
  return c.json({ success: true, deleted });
});

app.get("/api/tasks/:id", async (c) => {
  const id = c.req.param("id");
  if (!assertTaskId(id)) return fail(c, "invalid id", 400);
  const task = await getTask(c.env, Number(id));
  if (!task) return fail(c, "not found", 404);
  const [attempts, deadLetters] = await Promise.all([
    deliveryAttemptsForTask(c.env, task.id),
    deadLettersForTask(c.env, task.id),
  ]);
  return c.json({ success: true, item: task, attempts, deadLetters });
});

app.post("/api/tasks/:id/resend", async (c) => {
  const denied = requirePermission(c, "project:write");
  if (denied) return denied;
  const id = c.req.param("id");
  if (!assertTaskId(id)) return fail(c, "invalid id", 400);
  const task = await getTask(c.env, Number(id));
  if (!task) return fail(c, "not found", 404);
  const scheduleId = await resendTask(c.env, task.id);
  if (wantsHtml(c)) return c.redirect(`/tasks/${task.id}`);
  return c.json({ success: true, scheduleId }, 202);
});

app.post("/api/tasks/:id", deleteTaskHandler);
app.delete("/api/tasks/:id", deleteTaskHandler);

app.notFound(async (c) => {
  if (c.req.path.startsWith("/api/")) return c.json({ success: false, error: "not found" }, 404);
  const session = await readSession(c);
  return c.html(notFoundPage(session?.email), 404);
});

export { app };

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return app.fetch(request, env, ctx);
  },
  queue: handleScheduledQueue,
  scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      Promise.all([processDueSchedules(env), processDueBatches(env), runAllAlertChecks(env)]).then(() => undefined),
    );
  },
};

async function requireAdmin(c: Context<App>, next: () => Promise<void>) {
  const session = await readSession(c);
  if (!session) {
    if (c.req.path.startsWith("/api/")) return c.json({ success: false, error: "unauthorized" }, 401);
    return c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`);
  }
  const team = await ensureTeamContext(c.env, session.email, getCookie(c, "ng_team"));
  c.set("team", team);
  c.env.TEAM_ID = team.team.id;
  await next();
}

function requirePermission(c: Context<App>, scope: ApiScope): Response | null {
  const context = c.get("team");
  if (hasPermission(context.member.role, scope)) return null;
  if (c.req.path.startsWith("/api/")) return c.json({ success: false, error: `forbidden: ${scope}` }, 403);
  return c.text(`当前角色无权执行此操作（${scope}）`, 403);
}

async function renderTeamsPage(c: Context<App>, flash?: { kind: "ok" | "err"; text: string }) {
  const session = (await readSession(c))!;
  const current = c.get("team");
  const [teams, members, invites, audits] = await Promise.all([
    listTeamsForUser(c.env, session.email),
    listTeamMembers(c.env, current.team.id),
    listTeamInvites(c.env, current.team.id),
    listAuditLogs(c.env, current.team.id),
  ]);
  return c.html(teamsPage(session.email, current, teams, members, invites, audits, flash));
}

function setTeamCookie(c: Context<App>, teamId: string): void {
  setCookie(c, "ng_team", teamId, {
    httpOnly: true,
    sameSite: "Lax",
    secure: new URL(c.req.url).protocol === "https:",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

function requireTeamRoute(c: Context<App>): Response | null {
  if (c.req.param("id") === c.get("team").team.id) return null;
  if (c.req.path.startsWith("/api/")) return c.json({ success: false, error: "team context mismatch" }, 403);
  return c.text("团队上下文不匹配，请先切换团队", 403);
}

interface WebhookMaps {
  headerMap?: Record<string, string>;
  bodyMap?: Record<string, string>;
}

async function getWebhookEndpointById(c: Context<App>) {
  const id = c.req.param("id");
  return assertProjectId(id) ? getWebhookEndpoint(c.env, id) : null;
}

async function updateWebhookHandler(c: Context<App>) {
  const denied = requirePermission(c, "project:write");
  if (denied) return denied;
  const current = await getWebhookEndpointById(c);
  if (!current) return fail(c, "not found", 404);
  const body = await readBody(c);
  let maps: WebhookMaps;
  try {
    maps = webhookMaps(body);
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 400);
  }
  const patch: {
    name?: string;
    secret?: string;
    enabled?: boolean;
    headerMap?: Record<string, string>;
    bodyMap?: Record<string, string>;
  } = { ...maps };
  if (body.name !== undefined) patch.name = str(body.name);
  if (truthy(body.clear_secret)) patch.secret = "";
  else if (str(body.secret)) patch.secret = str(body.secret);
  if (body.enabled !== undefined || wantsHtml(c)) patch.enabled = truthy(body.enabled);
  const endpoint = await updateWebhookEndpoint(c.env, current.id, patch);
  if (!endpoint) return fail(c, "not found", 404);
  await recordAudit(
    c.env,
    c.get("team").team.id,
    (await readSession(c))!.email,
    "webhook.update",
    "webhook",
    current.id,
  );
  if (wantsHtml(c)) return c.redirect("/webhooks");
  return c.json({ success: true, item: publicWebhookEndpoint(endpoint) });
}

async function deleteWebhookHandler(c: Context<App>) {
  const denied = requirePermission(c, "project:write");
  if (denied) return denied;
  const current = await getWebhookEndpointById(c);
  if (!current) return fail(c, "not found", 404);
  await deleteWebhookEndpoint(c.env, current.id);
  await recordAudit(
    c.env,
    c.get("team").team.id,
    (await readSession(c))!.email,
    "webhook.delete",
    "webhook",
    current.id,
  );
  if (wantsHtml(c)) return c.redirect("/webhooks");
  return c.json({ success: true });
}

function webhookMaps(body: Record<string, unknown>): WebhookMaps {
  return {
    headerMap: parseWebhookMap(body.header_map, "Header", false),
    bodyMap: parseWebhookMap(body.body_map, "Body", true),
  };
}

function parseWebhookMap(value: unknown, label: string, jsonPath: boolean): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  const text = str(value).trim();
  if (!text) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`${label} 映射必须是有效 JSON`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${label} 映射必须是 JSON 对象`);
  const allowed = new Set(["source", "title", "content", "level"]);
  const output: Record<string, string> = {};
  for (const [field, item] of Object.entries(raw)) {
    if (!allowed.has(field) || typeof item !== "string") throw new Error(`${label} 映射字段或值无效: ${field}`);
    if (jsonPath && !item.startsWith("$.")) throw new Error(`${label} 路径必须以 $. 开头: ${field}`);
    if (!jsonPath && !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(item)) throw new Error(`${label} Header 名无效: ${item}`);
    output[field] = item;
  }
  return output;
}

async function updateProjectHandler(c: Context<App>) {
  const denied = requirePermission(c, "project:write");
  if (denied) return denied;
  const id = c.req.param("id");
  if (!assertProjectId(id)) return fail(c, "invalid id", 400);
  const body = await readBody(c);
  const patch: { name?: string; channels?: Channel[]; scopes?: ApiScope[]; enabled?: boolean } = {};
  if (body.name !== undefined) patch.name = str(body.name);
  if (
    body.channels !== undefined ||
    CHANNELS.some((channel) => body[`channel_${channel}`] !== undefined) ||
    wantsHtml(c)
  ) {
    patch.channels = channelsFrom(body);
  }
  if (body.scopes !== undefined || wantsHtml(c)) patch.scopes = scopesFrom(body);
  if (body.enabled !== undefined || wantsHtml(c)) {
    patch.enabled = body.enabled === undefined ? false : truthy(body.enabled);
  }
  const project = await updateProject(c.env, id, patch);
  if (!project) return fail(c, "not found", 404);
  await recordAudit(c.env, c.get("team").team.id, (await readSession(c))!.email, "project.update", "project", id);
  if (wantsHtml(c)) return c.redirect(`/projects/${project.id}`);
  return c.json({ success: true, item: publicProject(project) });
}

async function deleteProjectHandler(c: Context<App>) {
  const denied = requirePermission(c, "project:write");
  if (denied) return denied;
  const id = c.req.param("id");
  if (!assertProjectId(id)) return fail(c, "invalid id", 400);
  const ok = await softDeleteProject(c.env, id);
  if (!ok) return fail(c, "not found", 404);
  await recordAudit(c.env, c.get("team").team.id, (await readSession(c))!.email, "project.delete", "project", id);
  if (wantsHtml(c)) return c.redirect("/projects?flash=项目已软删除，历史任务仍保留。");
  return c.json({ success: true });
}

async function deleteTaskHandler(c: Context<App>) {
  const denied = requirePermission(c, "project:write");
  if (denied) return denied;
  const id = c.req.param("id");
  const body = c.req.method === "GET" ? {} : await readBody(c);
  if (!assertTaskId(id)) {
    if (wantsHtml(c)) return c.redirect(tasksRedirect(c, body, undefined, "任务 ID 无效"));
    return fail(c, "invalid id", 400);
  }
  const ok = await deleteTask(c.env, Number(id));
  if (!ok) {
    if (wantsHtml(c)) return c.redirect(tasksRedirect(c, body, undefined, "任务不存在或已删除"));
    return fail(c, "not found", 404);
  }
  if (wantsHtml(c)) return c.redirect(tasksRedirect(c, body, "已删除 1 条任务"));
  return c.json({ success: true, deleted: 1 });
}

function parseTaskFilter(c: Context<App>, body?: Record<string, unknown>) {
  const pick = (name: string) => str(body?.[name]) || c.req.query(name) || "";
  const projectId = pick("project_id") || undefined;
  const status = (pick("status") || undefined) as SendStatus | undefined;
  const fromRaw = pick("from") || undefined;
  const toRaw = pick("to") || undefined;
  const from = parseIsoDate(fromRaw) || undefined;
  let to = parseIsoDate(toRaw) || undefined;
  if (to && (toRaw || "").length === 10) {
    to = new Date(Date.parse(to) + 24 * 60 * 60 * 1000 - 1).toISOString();
  }
  const rawLimit = Number(pick("limit") || TASK_PAGE_SIZE);
  const rawOffset = Number(pick("offset") || 0);
  return {
    projectId: projectId && assertProjectId(projectId) ? projectId : undefined,
    status: status && ["pending", "sent", "partial", "failed"].includes(status) ? status : undefined,
    from,
    to,
    limit: Number.isFinite(rawLimit) ? rawLimit : TASK_PAGE_SIZE,
    offset: Number.isFinite(rawOffset) ? Math.max(Math.floor(rawOffset), 0) : 0,
  };
}

function tasksRedirect(
  c: Context<App>,
  body: Record<string, unknown> | undefined,
  ok?: string,
  err?: string,
  opts?: { dropOffset?: boolean },
): string {
  const qs = new URLSearchParams();
  const pick = (name: string) => str(body?.[name]) || c.req.query(name) || "";
  for (const key of ["project_id", "status", "from", "to", "offset"]) {
    if (opts?.dropOffset && key === "offset") continue;
    const value = pick(key);
    if (value) qs.set(key, value);
  }
  if (ok) qs.set("ok", ok);
  if (err) qs.set("err", err);
  const s = qs.toString();
  return s ? `/tasks?${s}` : "/tasks";
}

function nameMap(projects: { id: string; name: string }[]): Record<string, string> {
  return Object.fromEntries(projects.map((p) => [p.id, p.name]));
}

function scopesFrom(body: Record<string, unknown>): ApiScope[] {
  if (Array.isArray(body.scopes)) {
    const scopes = body.scopes.filter(isApiScope);
    return scopes.length ? scopes : ["notify:send"];
  }
  const scopes = API_SCOPES.filter((scope) => truthy(body[`scope_${scope.replace(":", "_")}`]));
  return scopes.length ? scopes : ["notify:send"];
}

function channelsFrom(body: Record<string, unknown>): Channel[] {
  if (Array.isArray(body.channels)) {
    return body.channels.filter(isChannel);
  }
  return CHANNELS.filter((channel) => truthy(body[`channel_${channel}`]));
}

function truthy(value: unknown): boolean {
  return value === true || value === 1 || value === "1" || value === "on" || value === "true";
}

async function readBody(c: Context<App>): Promise<Record<string, unknown>> {
  const type = c.req.header("content-type") || "";
  if (type.includes("application/json")) {
    try {
      const data = await c.req.json();
      return data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  try {
    const form = await c.req.parseBody({ all: true });
    return form as Record<string, unknown>;
  } catch {
    return {};
  }
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function wantsHtml(c: Context): boolean {
  const type = c.req.header("content-type") || "";
  const accept = c.req.header("accept") || "";
  return (
    type.includes("application/x-www-form-urlencoded") ||
    type.includes("multipart/form-data") ||
    accept.includes("text/html")
  );
}

function safeNext(value: string): string {
  if (value.startsWith("/") && !value.startsWith("//") && !value.includes("\\")) return value;
  return "/dashboard";
}

async function notifyUrlFrom(c: Context<App>): Promise<string> {
  const stored = await loadStoredSettings(c.env);
  return buildNotifyUrl(stored?.publicHost || "", new URL(c.req.url).origin);
}

function fail(c: Context<App>, error: string, status: 400 | 401 | 404) {
  if (wantsHtml(c)) return c.text(error, status);
  return c.json({ success: false, error }, status);
}
