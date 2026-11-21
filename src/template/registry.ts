import type { Channel, NotifyPayload } from "../types";
import { renderTemplate } from "./engine";

export type TemplateFormat = "text" | "html" | "json";
export type BuiltinTemplateName =
  "default-email" | "default-telegram" | "slack-blocks" | "discord-embed" | "markdown-card";

export interface TemplateDefinition {
  name: BuiltinTemplateName;
  channel: Channel;
  format: TemplateFormat;
  source: string;
}

export interface RenderedTemplate {
  name: string;
  format: TemplateFormat;
  content: string;
}

export const BUILTIN_TEMPLATES: Record<BuiltinTemplateName, TemplateDefinition> = {
  "default-email": {
    name: "default-email",
    channel: "email",
    format: "html",
    source: `<article><h1>{{title}}</h1><p>{{content}}</p><p><strong>{{source}}</strong> · {{level}} · {{data.success}}/{{data.total}} 成功，{{data.failed}} 失败</p><ul>{{#each data.details}}<li>{{name}}（{{id}}）：{{status}}{{#if error}} — {{error}}{{/if}}</li>{{else}}<li>无账号明细</li>{{/each}}</ul></article>`,
  },
  "default-telegram": {
    name: "default-telegram",
    channel: "telegram",
    format: "text",
    source: `[{{level}}] {{title}}\n{{content}}\n来源：{{source}}\n成功 {{data.success}} / {{data.total}}，失败 {{data.failed}}{{#each data.details}}\n- {{name}}：{{status}}{{/each}}`,
  },
  "slack-blocks": {
    name: "slack-blocks",
    channel: "slack",
    format: "json",
    source: `{"text":{{{json title}}},"blocks":[{"type":"header","text":{"type":"plain_text","text":{{{json title}}}}},{"type":"section","text":{"type":"mrkdwn","text":{{{json content}}}}},{"type":"context","elements":[{"type":"mrkdwn","text":{{{json source}}}}]}],"attachments":[{"color":"{{#ifEq level "success"}}#36a64f{{else}}#d72c41{{/ifEq}}","fields":[{"title":"成功","value":{{{json data.success}}},"short":true},{"title":"失败","value":{{{json data.failed}}},"short":true}]}]}`,
  },
  "discord-embed": {
    name: "discord-embed",
    channel: "discord",
    format: "json",
    source: `{"username":"Notify Gateway","embeds":[{"title":{{{json title}}},"description":{{{json content}}},"color":3066993,"fields":[{"name":"来源","value":{{{json source}}},"inline":true},{"name":"成功","value":{{{json data.success}}},"inline":true},{"name":"失败","value":{{{json data.failed}}},"inline":true}]}]}`,
  },
  "markdown-card": {
    name: "markdown-card",
    channel: "webhook",
    format: "text",
    source: `## {{title}}\n\n{{content}}\n\n- 来源：{{source}}\n- 级别：{{level}}\n- 成功：{{data.success}}/{{data.total}}\n- 失败：{{data.failed}}`,
  },
};

const CHANNEL_TEMPLATES: Record<Channel, BuiltinTemplateName> = {
  email: "default-email",
  telegram: "default-telegram",
  slack: "slack-blocks",
  discord: "discord-embed",
  webhook: "markdown-card",
  pushdeer: "markdown-card",
  serverchan: "markdown-card",
  bark: "markdown-card",
  feishu: "markdown-card",
  dingtalk: "markdown-card",
  wework: "markdown-card",
  matrix: "markdown-card",
};

export function builtinTemplateFor(channel: Channel): TemplateDefinition {
  return BUILTIN_TEMPLATES[CHANNEL_TEMPLATES[channel]];
}

export function renderChannelTemplate(
  channel: Channel,
  payload: NotifyPayload,
  overrides: Partial<Record<Channel, string>> = {},
): RenderedTemplate {
  const builtin = builtinTemplateFor(channel);
  const custom = overrides[channel];
  return {
    name: custom ? `project-${channel}` : builtin.name,
    format: builtin.format,
    content: renderTemplate(custom || builtin.source, payload),
  };
}

export function applyChannelTemplate(
  channel: Channel,
  payload: NotifyPayload,
  overrides: Partial<Record<Channel, string>> = {},
): NotifyPayload {
  const rendered = renderChannelTemplate(channel, payload, overrides);
  return { ...payload, content: rendered.content, rendered };
}
