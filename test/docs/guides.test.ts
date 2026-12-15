import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const guides = ["quick-start", "channels", "templates", "webhooks", "teams", "migration"];

describe("documentation site", () => {
  it("provides Chinese and English guides with Nextra routes", () => {
    for (const guide of guides) {
      expect(readFileSync(`docs/guides/${guide}.mdx`, "utf8").length).toBeGreaterThan(100);
      expect(readFileSync(`docs/guides/${guide}.en.mdx`, "utf8").length).toBeGreaterThan(100);
      expect(readFileSync(`docs/pages/guides/${guide}.mdx`, "utf8")).toContain(`../../guides/${guide}.mdx`);
      expect(readFileSync(`docs/pages/guides/${guide}.en.mdx`, "utf8")).toContain(`../../guides/${guide}.en.mdx`);
    }
  });

  it("contains ADRs for all major extension areas", () => {
    const files = readdirSync("docs/adr").filter((file) => file.endsWith(".md"));
    expect(files).toHaveLength(9);
    expect(readFileSync("docs/adr/0002-safe-template-subset.md", "utf8")).toContain("Handlebars");
    expect(readFileSync("docs/adr/0009-gitops-deployment.md", "utf8")).toContain("Cloudflare Workers");
  });
});
