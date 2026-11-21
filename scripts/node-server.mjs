import { Miniflare } from "miniflare";

const port = Number(process.env.PORT || 8787);
const mf = new Miniflare({
  modules: true,
  scriptPath: "dist/index.js",
  port,
  host: "0.0.0.0",
  kvNamespaces: ["NOTIFY_KV"],
  d1Databases: ["DB"],
  kvPersist: "/data/kv",
  d1Persist: "/data/d1",
  vars: {
    JWT_SECRET: process.env.JWT_SECRET || "dev-only-jwt-secret-change-before-deploy",
    KEY_HMAC_SECRET: process.env.KEY_HMAC_SECRET || "dev-only-hmac-secret-change-before-deploy",
    METRICS_TOKEN: process.env.METRICS_TOKEN || "",
    ALERT_PROJECT_ID: process.env.ALERT_PROJECT_ID || "",
  },
});
await mf.startServer();
console.log(`Notify Gateway compatibility server listening on ${port}`);

async function shutdown() {
  await mf.dispose();
  process.exit(0);
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
