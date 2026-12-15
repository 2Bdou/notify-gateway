import { describe, expect, it } from "vitest";
import { templateEditor } from "../../src/ui/template-editor";
import type { Project } from "../../src/types";

const project: Project = {
  id: "prj_template",
  name: "Template project",
  apiKey: "secret-key",
  apiKeyHash: "hash",
  channels: ["email", "slack"],
  template: { slack: '{"text":"{{title}}","x":"</script>"}' },
  enabled: true,
  deleted: false,
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
};

describe("project template editor", () => {
  it("includes CodeMirror 6, built-in choices and escaped custom templates", () => {
    const html = templateEditor(project);
    expect(html).toContain("codemirror@6.0.1");
    expect(html).toContain("/api/projects/prj_template/template");
    expect(html).toContain("default-email");
    expect(html).toContain("slack-blocks");
    expect(html).not.toContain('{"text":"{{title}}","x":"</script>"}');
    expect(html).toContain("&lt;/script&gt;");
  });
});
