import { describe, expect, it } from "vitest";
import { useTranslation } from "../../src/ui/i18n";
import { layout } from "../../src/ui/layout";

describe("UI i18n", () => {
  it("translates navigation and falls back to Chinese", () => {
    expect(useTranslation("en").t("nav.dashboard")).toBe("Dashboard");
    expect(useTranslation("zh").t("nav.dashboard")).toBe("总览");
    expect(useTranslation("en").t("missing.key")).toBe("missing.key");
  });

  it("embeds language resources and the switcher", () => {
    const html = layout({ title: "test", email: "admin@example.com", body: "content" });
    expect(html).toContain('data-i18n="nav.dashboard"');
    expect(html).toContain('id="i18n-switch"');
    expect(html).toContain("Dashboard");
    expect(html).toContain("ng_locale");
  });
});
