import { Miniflare } from "miniflare";
import { API_SCOPES, ensureTeamContext } from "../src/auth/team";
import { CHANNELS } from "../src/channels/names";
import { listProjects, createProject } from "../src/projects";
import { ensureSchema } from "../src/schema";
import { emptyStored, saveStoredSettings } from "../src/settings";
import { insertTask } from "../src/tasks";
import type { Env } from "../src/types";

const mf = new Miniflare({
  modules: true,
  script: "export default { fetch() { return new Response('ok'); } }",
  kvNamespaces: ["NOTIFY_KV"],
  d1Databases: ["DB"],
});

try {
  const env = {
    NOTIFY_KV: await mf.getKVNamespace("NOTIFY_KV"),
    DB: await mf.getD1Database("DB"),
  } as Env;
  await ensureSchema(env.DB);
  const team = await ensureTeamContext(env, "seed@example.com");
  env.TEAM_ID = team.team.id;
  const existing = await listProjects(env);
  const project = existing[0] || (await createProject(env, "演示项目", [...CHANNELS], [...API_SCOPES]));
  await saveStoredSettings(env, emptyStored());
  if (!existing.length) {
    for (const level of ["success", "partial", "failed"] as const) {
      await insertTask(env, project.id, {
        source: "seed",
        title: `演示任务 ${level}`,
        content: "本地种子数据，不会触发外部发送。",
        level,
        channel: ["email"],
        data: { total: 1, success: level === "success" ? 1 : 0, failed: level === "failed" ? 1 : 0, details: [] },
      }, { sendStatus: "pending" });
    }
  }
  console.log(JSON.stringify({ teamId: team.team.id, projectId: project.id, apiKey: project.apiKey }));
} finally {
  await mf.dispose();
}
