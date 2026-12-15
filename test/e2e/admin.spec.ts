import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";

test("admin full journey", async ({ page, request }) => {
  const email = `admin-${Date.now()}@example.com`;
  const password = "test-password-123";
  const teamName = `Team ${faker.company.name()}`;
  const projectName = `Project ${faker.commerce.productName()}`;

  await page.goto("/setup");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "创建并进入后台" }).click();
  await expect(page).toHaveURL(/dashboard/);

  await page.goto("/teams");
  await page.locator('form[action="/api/teams"] input[name="name"]').fill(teamName);
  await page.getByRole("button", { name: "创建并切换" }).click();
  await expect(page.getByText(teamName)).toBeVisible();

  await page.goto("/projects");
  await page.locator('input[name="name"]').fill(projectName);
  await page.getByRole("button", { name: "新建项目" }).click();
  await expect(page).toHaveURL(/projects\/prj_/);
  await expect(page.locator(".keybox").first()).toBeVisible();

  await page.goto("/settings");
  await expect(page.locator("#settings-slack")).toBeVisible();
  await page.locator("#settings-slack button").first().click();
  await expect(page).toHaveURL(/settings\?(ok|err)=/);

  await page.goto("/tasks");
  await expect(page.getByRole("heading", { name: "任务" })).toBeVisible();
  const csv = await request.get("/api/tasks/export");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");

  await page.goto("/webhooks");
  await expect(page.getByRole("heading", { name: "Webhook" })).toBeVisible();
  await page.goto("/monitoring");
  await expect(page.getByRole("heading", { name: "监控" })).toBeVisible();
});
