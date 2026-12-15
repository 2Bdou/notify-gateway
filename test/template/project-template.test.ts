import { describe, expect, it } from "vitest";
import { createProject, publicProject, updateProjectTemplate } from "../../src/projects";
import type { Env, Project } from "../../src/types";

function testEnv() {
  const values = new Map<string, string>();
  const statements: Array<{ sql: string; binds: unknown[] }> = [];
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
        bind(...binds: unknown[]) {
          statements.push({ sql, binds });
          return {
            async run() {
              return { meta: { last_row_id: 1, changes: 1 } };
            },
          };
        },
      };
    },
  };
  return { env: { NOTIFY_KV: kv, DB: db } as unknown as Env, values, statements };
}

describe("project template persistence", () => {
  it("stores, updates and removes channel overrides", async () => {
    const { env, values, statements } = testEnv();
    const project = await createProject(env, "demo", ["slack"]);
    expect(project.template).toEqual({});
    expect(publicProject(project).template).toEqual({});
    expect(statements[0]?.sql).toContain("template");

    const source = '{"text":{{{json title}}}}';
    const updated = await updateProjectTemplate(env, project.id, "slack", source);
    expect(updated?.template.slack).toBe(source);
    const cached = JSON.parse(values.get(`project:${project.id}`) || "{}") as Project;
    expect(cached.template.slack).toBe(source);
    expect(statements.at(-1)?.binds).toContain(JSON.stringify({ slack: source }));

    const fallback = await updateProjectTemplate(env, project.id, "slack", null);
    expect(fallback?.template).toEqual({});
  });
});
