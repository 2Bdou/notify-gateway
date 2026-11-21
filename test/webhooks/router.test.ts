import { describe, expect, it } from "vitest";
import { hmacSha256Hex } from "../../src/crypto";
import { handleInboundWebhook, mappedFields, webhookRateLimits } from "../../src/webhooks/router";
import type { WebhookEndpoint } from "../../src/webhooks/types";
import type { Env, Project } from "../../src/types";
import { githubPush } from "../fixtures/webhooks";

const endpoint: WebhookEndpoint = {
  id: "wh_github1",
  projectId: "prj_github",
  provider: "github",
  name: "GitHub",
  secret: "secret",
  enabled: true,
  headerMap: { source: "X-Source" },
  bodyMap: { title: "$.repository.full_name", content: "$.head_commit.message" },
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
};

const project: Project = {
  id: "prj_github",
  name: "GitHub project",
  apiKey: "key",
  apiKeyHash: "hash",
  channels: ["email"],
  template: {},
  enabled: true,
  deleted: false,
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
};

function routerEnv() {
  const values = new Map<string, string>([[`project:${project.id}`, JSON.stringify(project)]]);
  const endpointRow = {
    id: endpoint.id,
    project_id: endpoint.projectId,
    provider: endpoint.provider,
    name: endpoint.name,
    secret: endpoint.secret,
    enabled: 1,
    header_map: JSON.stringify(endpoint.headerMap),
    body_map: JSON.stringify(endpoint.bodyMap),
    created_at: endpoint.createdAt,
    updated_at: endpoint.updatedAt,
  };
  const kv = {
    async get(key: string, type?: string) {
      const value = values.get(key) || null;
      return type === "json" && value ? (JSON.parse(value) as unknown) : value;
    },
    async put(key: string, value: string) {
      values.set(key, value);
    },
    async delete(key: string) {
      values.delete(key);
    },
  };
  const db = {
    prepare(sql: string) {
      return {
        bind() {
          return {
            async all() {
              return { results: sql.includes("webhook_endpoints") ? [endpointRow] : [] };
            },
            async run() {
              return { meta: { last_row_id: 42, changes: 1 } };
            },
          };
        },
      };
    },
  };
  return { NOTIFY_KV: kv, DB: db } as unknown as Env;
}

describe("inbound webhook router", () => {
  it("maps headers and safe JSONPath values", () => {
    const mapped = mappedFields(githubPush, new Headers({ "X-Source": "mapped-source" }), endpoint);
    expect(mapped).toMatchObject({ source: "mapped-source", title: "example/notify" });
    expect(
      mappedFields(githubPush, new Headers(), { ...endpoint, bodyMap: { content: "$.__proto__.x" } }).content,
    ).toBeUndefined();
    expect(webhookRateLimits({} as Env)).toEqual({ ip: 120, project: 240, provider: 300 });
  });

  it("dispatches a signed GitHub request to mock channels", async () => {
    const raw = JSON.stringify(githubPush);
    const signature = await hmacSha256Hex("secret", raw);
    const request = new Request("https://example.com/webhook/github", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-GitHub-Event": "push",
        "X-Hub-Signature-256": `sha256=${signature}`,
      },
      body: raw,
    });
    const response = await handleInboundWebhook(routerEnv(), request, "github");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      success: boolean;
      taskId: number;
      channels: Record<string, { mock?: boolean }>;
    };
    expect(body.success).toBe(true);
    expect(body.taskId).toBe(42);
    expect(body.channels.email?.mock).toBe(true);
  });

  it("rejects invalid signatures before task insertion", async () => {
    const request = new Request("https://example.com/webhook/github", {
      method: "POST",
      headers: { "X-GitHub-Event": "push", "X-Hub-Signature-256": "sha256=bad" },
      body: JSON.stringify(githubPush),
    });
    const response = await handleInboundWebhook(routerEnv(), request, "github");
    expect(response.status).toBe(401);
  });
});
