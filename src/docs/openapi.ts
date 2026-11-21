export interface ApiOperation {
  method: "get" | "post" | "put" | "delete";
  path: string;
  summary: string;
  request?: unknown;
  response: unknown;
}

const notifyRequest = {
  source: "renew-client",
  title: "Backup completed",
  content: "One account backed up successfully",
  level: "success",
  channel: ["email"],
  data: { total: 1, success: 1, failed: 0, details: [] },
};
const successResponse = {
  success: true,
  taskId: 1,
  projectId: "prj_example",
  channels: { email: { status: "sent", mock: true } },
};
const itemResponse = { success: true, item: { id: "prj_example", name: "example" } };
const errorResponse = {
  success: false,
  error: "validation failed",
  errors: [{ field: "source", message: "source is required" }],
};

export const API_OPERATIONS: ApiOperation[] = [
  {
    method: "get",
    path: "/health",
    summary: "Worker, KV, D1 and channel health",
    response: { ok: true, kv: true, d1: true, channels: { email: { configured: false } } },
  },
  {
    method: "get",
    path: "/metrics",
    summary: "Prometheus metrics",
    response: 'send_total{channel="email",status="sent",team="team_default"} 1',
  },
  {
    method: "post",
    path: "/api/notify",
    summary: "Send, schedule or batch a notification",
    request: notifyRequest,
    response: successResponse,
  },
  {
    method: "post",
    path: "/webhook/{provider}",
    summary: "Receive a provider webhook",
    request: { repository: { full_name: "example/notify" }, ref: "refs/heads/main", commits: [] },
    response: successResponse,
  },
  {
    method: "post",
    path: "/webhook/{provider}/{endpointId}",
    summary: "Receive a webhook for a specific endpoint",
    request: { title: "Deploy completed", content: "Production deploy succeeded" },
    response: successResponse,
  },
  {
    method: "post",
    path: "/api/setup",
    summary: "Create the first administrator",
    request: { email: "admin@example.com", password: "strong-password" },
    response: { success: true, email: "admin@example.com" },
  },
  {
    method: "post",
    path: "/api/auth/login",
    summary: "Log in",
    request: { email: "admin@example.com", password: "strong-password" },
    response: { success: true, token: "jwt-example", email: "admin@example.com" },
  },
  { method: "post", path: "/api/auth/logout", summary: "Log out", response: { success: true } },
  {
    method: "get",
    path: "/api/projects",
    summary: "List projects in the current team",
    response: { success: true, items: [itemResponse.item] },
  },
  {
    method: "post",
    path: "/api/projects",
    summary: "Create a project",
    request: { name: "renewal", channels: ["email"], scopes: ["notify:send"] },
    response: itemResponse,
  },
  {
    method: "put",
    path: "/api/projects/{id}",
    summary: "Update a project",
    request: { name: "renewal-production", enabled: true },
    response: itemResponse,
  },
  { method: "delete", path: "/api/projects/{id}", summary: "Soft-delete a project", response: { success: true } },
  {
    method: "post",
    path: "/api/projects/{id}/regenerate",
    summary: "Rotate a project API key",
    response: { success: true, item: itemResponse.item, apiKey: "new-secret-key" },
  },
  {
    method: "post",
    path: "/api/projects/{id}/template",
    summary: "Set or reset a channel template",
    request: { template_channel: "slack", template_name: "custom", template_source: '{"text":{{{json title}}}}' },
    response: itemResponse,
  },
  { method: "get", path: "/api/tasks", summary: "List task logs", response: { success: true, items: [], total: 0 } },
  {
    method: "get",
    path: "/api/tasks/export",
    summary: "Export task logs as CSV",
    response: "id,created_at,project_id,title\n1,2024-01-01,prj_example,Backup",
  },
  {
    method: "get",
    path: "/api/tasks/{id}",
    summary: "Get a task with retry timeline and dead letters",
    response: { ...itemResponse, attempts: [], deadLetters: [] },
  },
  {
    method: "post",
    path: "/api/tasks/{id}/resend",
    summary: "Manually resend a task",
    response: { success: true, scheduleId: "sch_1_1700000000" },
  },
  {
    method: "post",
    path: "/api/tasks/delete",
    summary: "Delete tasks by ids",
    request: { ids: [1, 2] },
    response: { success: true, deleted: 2 },
  },
  {
    method: "post",
    path: "/api/tasks/delete-filtered",
    summary: "Delete tasks matching filters",
    request: { project_id: "prj_example", status: "failed" },
    response: { success: true, deleted: 2 },
  },
  { method: "delete", path: "/api/tasks/{id}", summary: "Delete one task", response: { success: true, deleted: 1 } },
  {
    method: "get",
    path: "/api/settings",
    summary: "Get masked team channel settings",
    response: { success: true, item: { smtpReady: false, telegramReady: false, integrations: {} } },
  },
  {
    method: "put",
    path: "/api/settings",
    summary: "Update team channel settings",
    request: { smtp_host: "smtp.example.com", smtp_user: "notify@example.com", smtp_password: "secret" },
    response: { success: true, item: { smtpReady: true } },
  },
  {
    method: "post",
    path: "/api/settings/test/{channel}",
    summary: "Send a test message to a channel",
    request: { slack_webhookUrl: "https://hooks.slack.com/services/T/B/key" },
    response: { success: true, mock: true, result: { status: "sent", mock: true } },
  },
  { method: "get", path: "/api/webhooks", summary: "List webhook endpoints", response: { success: true, items: [] } },
  {
    method: "post",
    path: "/api/webhooks",
    summary: "Create a webhook endpoint",
    request: { name: "GitHub", project_id: "prj_example", provider: "github", secret: "secret" },
    response: { success: true, item: { id: "wh_example" }, secret: "generated-once" },
  },
  {
    method: "put",
    path: "/api/webhooks/{id}",
    summary: "Update a webhook endpoint",
    request: { name: "GitHub production", enabled: true },
    response: { success: true, item: { id: "wh_example" } },
  },
  { method: "delete", path: "/api/webhooks/{id}", summary: "Delete a webhook endpoint", response: { success: true } },
  {
    method: "post",
    path: "/api/webhooks/{id}/test",
    summary: "Transform and send a webhook test",
    response: successResponse,
  },
  {
    method: "get",
    path: "/api/teams",
    summary: "List teams for the current administrator",
    response: { success: true, items: [], currentTeamId: "team_default" },
  },
  {
    method: "post",
    path: "/api/teams",
    summary: "Create a team",
    request: { name: "SRE" },
    response: { success: true, item: { team: { id: "team_sre", name: "SRE" } } },
  },
  {
    method: "get",
    path: "/api/teams/{id}",
    summary: "Get team members, invites and audit logs",
    response: { success: true, item: {}, members: [], invites: [], audits: [] },
  },
  {
    method: "post",
    path: "/api/teams/{id}/switch",
    summary: "Switch the active team",
    request: { team_id: "team_sre" },
    response: { success: true, item: {} },
  },
  {
    method: "post",
    path: "/api/teams/{id}/invites",
    summary: "Create a team invitation",
    request: { role: "member" },
    response: { success: true, inviteUrl: "https://example.com/join?code=secret" },
  },
  {
    method: "post",
    path: "/api/teams/{id}/invites/{inviteId}/revoke",
    summary: "Revoke an invitation",
    response: { success: true },
  },
  {
    method: "post",
    path: "/api/teams/{id}/members/{memberId}",
    summary: "Change a member role",
    request: { role: "admin" },
    response: { success: true },
  },
  {
    method: "delete",
    path: "/api/teams/{id}/members/{memberId}",
    summary: "Remove a team member",
    response: { success: true },
  },
  {
    method: "post",
    path: "/api/teams/{id}/delete",
    summary: "Soft-delete a team and disable its projects",
    response: { success: true },
  },
  {
    method: "get",
    path: "/api/metrics",
    summary: "Dashboard metrics for the current team",
    response: {
      sendTotal: 10,
      failureRate: 0.01,
      averageLatencyMs: 42,
      queueDepth: 0,
      history: [],
      topErrors: [],
      channelHealth: [],
    },
  },
  {
    method: "post",
    path: "/join",
    summary: "Accept a team invitation",
    request: { code: "invitation-code" },
    response: { success: true, item: {} },
  },
];

export const OPENAPI_DOCUMENT = {
  openapi: "3.1.0",
  info: {
    title: "Notify Gateway API",
    version: "0.1.0",
    description:
      "Multi-tenant multi-channel notification gateway. Every operation includes x-example-request and x-example-response.",
  },
  servers: [{ url: "https://notify.example.com", description: "Production example" }],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT or project API key" },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["success", "error"],
        properties: {
          success: { type: "boolean", example: false },
          error: { type: "string", example: "validation failed" },
        },
        example: errorResponse,
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: buildPaths(API_OPERATIONS),
};

function buildPaths(operations: ApiOperation[]): Record<string, Record<string, unknown>> {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const operation of operations) {
    const pathItem = paths[operation.path] || {};
    pathItem[operation.method] = buildOperation(operation);
    paths[operation.path] = pathItem;
  }
  return paths;
}

function buildOperation(operation: ApiOperation): Record<string, unknown> {
  return {
    summary: operation.summary,
    "x-example-request": operation.request ?? null,
    "x-example-response": operation.response,
    ...(operation.request
      ? {
          requestBody: {
            required: true,
            content: { "application/json": { schema: { type: "object" }, example: operation.request } },
          },
        }
      : {}),
    responses: {
      "200": {
        description: "Successful response",
        content: { "application/json": { example: operation.response } },
      },
      "400": {
        description: "Validation or provider error",
        content: { "application/json": { schema: { $ref: "#/components/schemas/Error" }, example: errorResponse } },
      },
    },
  };
}
