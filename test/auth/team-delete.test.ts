import { describe, expect, it, vi } from "vitest";
import { softDeleteTeam } from "../../src/auth/team";
import type { Env, Project } from "../../src/types";

describe("team soft deletion", () => {
  it("invalidates cached projects and API key mappings", async () => {
    const project: Project = {
      id: "prj_team",
      name: "team project",
      apiKey: "key",
      apiKeyHash: "hash",
      teamId: "team_delete",
      scopes: ["notify:send"],
      channels: ["email"],
      template: {},
      enabled: true,
      deleted: false,
      createdAt: "2024-01-01T00:00:00.000Z",
      updatedAt: "2024-01-01T00:00:00.000Z",
    };
    const kv = {
      get: vi.fn().mockResolvedValue(project),
      put: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const env = {
      NOTIFY_KV: kv,
      DB: {
        prepare() {
          return {
            bind() {
              return {
                async all() {
                  return { results: [{ id: project.id, api_key_hash: project.apiKeyHash }] };
                },
                async run() {
                  return { meta: { changes: 1 } };
                },
              };
            },
          };
        },
      },
    } as unknown as Env;
    expect(await softDeleteTeam(env, "team_delete", "owner@example.com")).toBe(true);
    expect(project.deleted).toBe(true);
    expect(project.enabled).toBe(false);
    expect(kv.put).toHaveBeenCalledWith("project:prj_team", expect.stringContaining('"deleted":true'));
    expect(kv.delete).toHaveBeenCalledWith("project_key:hash");
  });
});
