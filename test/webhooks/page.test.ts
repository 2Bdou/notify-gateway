import { describe, expect, it } from "vitest";
import { publicWebhookEndpoint } from "../../src/webhooks/store";
import { webhooksPage } from "../../src/ui/webhooks";
import type { WebhookEndpoint } from "../../src/webhooks/types";

const endpoint: WebhookEndpoint = {
  id: "wh_test123",
  projectId: "prj_test",
  provider: "custom",
  name: "Custom CI",
  secret: "super-secret-token",
  enabled: true,
  headerMap: { source: "X-Source" },
  bodyMap: { title: "$.title" },
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
};

describe("webhook admin page", () => {
  it("renders create, edit, test and toggle forms without exposing secrets", () => {
    const html = webhooksPage("admin@example.com", [publicWebhookEndpoint(endpoint)], []);
    expect(html).toContain("/api/webhooks");
    expect(html).toContain("/api/webhooks/wh_test123/test");
    expect(html).toContain("clear_secret");
    expect(html).toContain("$.title");
    expect(html).not.toContain("super-secret-token");
    expect(html).toContain("••••");
  });
});
