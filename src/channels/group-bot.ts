import type { NotifyPayload } from "../types";

export function groupMarkdown(payload: NotifyPayload, mentionAll = false, mentionSyntax = "<@all>"): string {
  const summary = `${payload.data.success}/${payload.data.total} 成功，${payload.data.failed} 失败`;
  const mention = mentionAll ? `\n${mentionSyntax}` : "";
  const base =
    payload.rendered?.format === "text"
      ? payload.rendered.content
      : `## ${payload.title}\n\n${payload.content}\n\n- 来源：${payload.source}\n- 级别：${payload.level}\n- 汇总：${summary}`;
  return `${base}${mention}`;
}

export function groupText(payload: NotifyPayload): string {
  return `[${payload.level}] ${payload.title}\n${payload.content}\n${payload.data.success}/${payload.data.total} 成功，${payload.data.failed} 失败`;
}
