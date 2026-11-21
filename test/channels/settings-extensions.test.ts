import { describe, expect, it } from "vitest";
import {
  applySettingsPatch,
  emptyStored,
  envFallback,
  patchFromBody,
  publicSettings,
  resolveChannelConfig,
} from "../../src/settings";
import type { Env } from "../../src/types";
import { settingsPage } from "../../src/ui/pages";

describe("extended channel settings", () => {
  it("resolves environment fallback and readiness", () => {
    const stored = emptyStored();
    const env = {
      SLACK_WEBHOOK_URL: "https://hooks.slack.com/services/T/B/key",
      BARK_DEVICE_KEYS: "device-1",
    } as Env;
    const config = resolveChannelConfig(stored, env);
    expect(config.integrationReady.slack).toBe(true);
    expect(config.integrationReady.bark).toBe(true);
    expect(config.integrationReady.discord).toBe(false);
    expect(envFallback(env).integrations.slack?.webhookUrl).toContain("hooks.slack.com");
  });

  it("preserves empty secrets, updates values and clears explicitly", () => {
    const stored = applySettingsPatch(emptyStored(), {
      integrations: { slack: { fields: { webhookUrl: "https://hooks.slack.com/services/T/B/secret" }, clear: [] } },
    });
    const preserved = applySettingsPatch(stored, patchFromBody({ slack_webhookUrl: "", slack_channel: "#ops" }));
    expect(preserved.integrations.slack?.webhookUrl).toContain("/secret");
    expect(preserved.integrations.slack?.channel).toBe("#ops");
    const cleared = applySettingsPatch(preserved, patchFromBody({ clear_slack_webhookUrl: "1" }));
    expect(cleared.integrations.slack?.webhookUrl).toBe("");
  });

  it("masks secrets in API and HTML while exposing test buttons", () => {
    const stored = applySettingsPatch(emptyStored(), {
      integrations: {
        discord: { fields: { webhookUrl: "https://discord.com/api/webhooks/123/super-secret" }, clear: [] },
      },
    });
    const pub = publicSettings(stored, {} as Env);
    expect(pub.integrations.discord.fields.webhookUrl).toContain("••••");
    expect(JSON.stringify(pub)).not.toContain("super-secret");
    const html = settingsPage("admin@example.com", pub);
    expect(html).toContain("/api/settings/test-discord");
    expect(html).toContain("/api/settings/test-matrix");
    expect(html).not.toContain("super-secret");
  });

  it("parses nested JSON integration patches", () => {
    const patch = patchFromBody({ integrations: { webhook: { method: "PUT", hmacSecret: "secret" } } });
    expect(patch.integrations?.webhook?.fields).toMatchObject({ method: "PUT", hmacSecret: "secret" });
  });
});
