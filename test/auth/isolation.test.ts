import { describe, expect, it } from "vitest";
import { hashApiKey, hmacSecret } from "../../src/crypto";
import { handleNotify } from "../../src/notify";
import { getProject, listProjects } from "../../src/projects";
import { settingsKey } from "../../src/settings";
import { taskWhere } from "../../src/tasks";
import type { Env, Project } from "../../src/types";

function projectFixture(teamId: string, scopes: Project["scopes"]): Project {
  return {
    id: "prj_isolation",
    name: "isolation",
    apiKey: "key",
    apiKeyHash: "hash",
    teamId,
    scopes,
    channels: ["email"],
    template: {},
    enabled: true,
    deleted: false,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
  };
}

describe("tenant isolation", () => {
  it("rejects cached projects from another team", async () => {
    const project = projectFixture("team_a", ["notify:send"]);
    const env = {
      TEAM_ID: "team_b",
      NOTIFY_KV: {
        async get() {
          return project;
        },
      },
      DB: {
        prepare() {
          throw new Error("D1 must not be called");
        },
      },
    } as unknown as Env;
    expect(await getProject(env, project.id)).toBeNull();
  });

  it("adds team filters to project and task queries", async () => {
    let sql = "";
    let binds: unknown[] = [];
    const env = {
      TEAM_ID: "team_a",
      DB: {
        prepare(query: string) {
          sql = query;
          return {
            bind(...values: unknown[]) {
              binds = values;
              return {
                async all() {
                  return { results: [] };
                },
              };
            },
          };
        },
      },
    } as unknown as Env;
    await listProjects(env);
    expect(sql).toContain("team_id = ?");
    expect(binds).toEqual(["team_a"]);
    expect(taskWhere({}, "team_a")).toEqual({ clause: "WHERE team_id = ?", binds: ["team_a"] });
    expect(settingsKey("team_a")).toBe("settings:channels:team_a");
    expect(settingsKey("team_default")).toBe("settings:channels");
  });

  it("rejects project keys without notify:send scope", async () => {
    const project = projectFixture("team_a", ["team:read"]);
    const apiKey = "test-api-key";
    const hash = await hashApiKey(hmacSecret(undefined), apiKey);
    project.apiKeyHash = hash;
    const values = new Map<string, string>([
      [`project:${project.id}`, JSON.stringify(project)],
      [`project_key:${hash}`, project.id],
    ]);
    const env = {
      NOTIFY_KV: {
        async get(key: string, type?: string) {
          const value = values.get(key) || null;
          return type === "json" && value ? (JSON.parse(value) as unknown) : value;
        },
        async put(key: string, value: string) {
          values.set(key, value);
        },
      },
    } as unknown as Env;
    const response = await handleNotify(
      env,
      new Request("https://example.com/api/notify", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: "{}",
      }),
    );
    expect(response.status).toBe(403);
    expect(await response.text()).toContain("notify:send");
  });
});
