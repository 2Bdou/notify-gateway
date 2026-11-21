import { describe, expect, it } from "vitest";

const miniflareModule = "miniflare";
const available = await import(miniflareModule).then(() => true).catch(() => false);

describe.skipIf(!available)("Miniflare Worker integration", () => {
  it("runs a Worker fetch with KV and D1 bindings", async () => {
    const { Miniflare } = await import(miniflareModule);
    const mf = new Miniflare({
      modules: true,
      script: `export default { async fetch(request, env) { await env.NOTIFY_KV.put('ping', 'pong'); const value = await env.NOTIFY_KV.get('ping'); await env.DB.prepare('CREATE TABLE IF NOT EXISTS checks (id INTEGER)').run(); return new Response(value); } }`,
      kvNamespaces: ["NOTIFY_KV"],
      d1Databases: ["DB"],
    });
    const response = await mf.dispatchFetch("http://localhost/health");
    expect(await response.text()).toBe("pong");
    await mf.dispose();
  });
});
