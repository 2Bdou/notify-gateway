import { describe, expect, it } from "vitest";
import { CHANNELS } from "../../src/channels/names";
import {
  applyChannelTemplate,
  BUILTIN_TEMPLATES,
  builtinTemplateFor,
  renderChannelTemplate,
} from "../../src/template/registry";
import { notifyFixture } from "../fixtures/notify";

describe("template registry", () => {
  it("provides five built-in templates and a fallback for every channel", () => {
    expect(Object.keys(BUILTIN_TEMPLATES)).toHaveLength(5);
    for (const channel of CHANNELS) {
      expect(builtinTemplateFor(channel).name).toBeTruthy();
      expect(renderChannelTemplate(channel, notifyFixture()).content).toBeTruthy();
    }
  });

  it("renders valid Slack blocks and Discord embeds", () => {
    const slack = JSON.parse(renderChannelTemplate("slack", notifyFixture()).content) as Record<string, unknown>;
    const discord = JSON.parse(renderChannelTemplate("discord", notifyFixture()).content) as Record<string, unknown>;
    expect(slack.blocks).toBeDefined();
    expect(slack.text).toBe("备份完成");
    expect(discord.embeds).toBeDefined();
  });

  it("uses project overrides and marks rendered payloads", () => {
    const rendered = renderChannelTemplate("email", notifyFixture(), { email: "<h1>{{title}}</h1>" });
    expect(rendered).toEqual({ name: "project-email", format: "html", content: "<h1>备份完成</h1>" });
    const payload = applyChannelTemplate("email", notifyFixture(), { email: "<h1>{{title}}</h1>" });
    expect(payload.content).toBe("<h1>备份完成</h1>");
    expect(payload.rendered?.name).toBe("project-email");
    expect(payload.channel).toEqual(["email", "telegram"]);
  });
});
