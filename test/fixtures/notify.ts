import type { NotifyPayload } from "../../src/types";

export function notifyFixture(overrides: Partial<NotifyPayload> = {}): NotifyPayload {
  return {
    source: "fixture",
    title: "备份完成",
    content: "1 个账号处理成功。",
    level: "success",
    channel: ["email", "telegram"],
    data: {
      total: 1,
      success: 1,
      failed: 0,
      details: [{ id: "account-1", name: "示例账号", status: "success" }],
    },
    ...overrides,
  };
}
