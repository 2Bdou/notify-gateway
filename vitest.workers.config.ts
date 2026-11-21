import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers";

export default defineWorkersConfig({
  test: {
    include: ["test/integration/miniflare.test.ts"],
    poolOptions: {
      workers: {
        wrangler: { configPath: "./wrangler.toml" },
        miniflare: {
          d1Databases: ["DB"],
          kvNamespaces: ["NOTIFY_KV"],
          compatibilityFlags: ["nodejs_compat"],
        },
      },
    },
  },
});
