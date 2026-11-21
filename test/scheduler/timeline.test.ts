import { describe, expect, it } from "vitest";
import { taskDetailPage } from "../../src/ui/pages";
import type { TaskRecord } from "../../src/types";

const task: TaskRecord = {
  id: 7,
  projectId: "prj_test",
  source: "test",
  title: "failed task",
  content: "content",
  level: "failed",
  data: null,
  emailStatus: "failed",
  telegramStatus: null,
  emailMessageId: null,
  telegramMessageId: null,
  sendStatus: "failed",
  error: "SMTP timeout",
  createdAt: "2024-01-01T00:00:00.000Z",
};

describe("task retry timeline", () => {
  it("shows attempts, dead letter reasons and a resend action", () => {
    const html = taskDetailPage("admin@example.com", task, "demo", {
      attempts: [
        {
          id: 1,
          taskId: 7,
          channel: "email",
          attempt: 2,
          status: "failed",
          error: "SMTP timeout",
          latencyMs: 8000,
          nextRunAt: "2024-01-01T00:01:00.000Z",
          createdAt: "2024-01-01T00:00:00.000Z",
        },
      ],
      deadLetters: [
        {
          id: 1,
          taskId: 7,
          projectId: "prj_test",
          channel: "email",
          payload: {},
          attempt: 3,
          reason: "retry exhausted",
          createdAt: "2024-01-01T00:02:00.000Z",
          retriedAt: null,
        },
      ],
    });
    expect(html).toContain("重试时间线");
    expect(html).toContain("retry exhausted");
    expect(html).toContain("8000ms");
    expect(html).toContain("/api/tasks/7/resend");
  });
});
