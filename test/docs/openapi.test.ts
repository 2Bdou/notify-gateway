import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { API_OPERATIONS } from "../../src/docs/openapi";

describe("OpenAPI generation", () => {
  it("documents unique operations with request and response examples", () => {
    const paths = new Set<string>();
    for (const operation of API_OPERATIONS) {
      const key = `${operation.method} ${operation.path}`;
      expect(paths.has(key)).toBe(false);
      paths.add(key);
      expect(operation.response).toBeDefined();
      expect(operation.path.startsWith("/")).toBe(true);
    }
    expect(API_OPERATIONS.length).toBeGreaterThanOrEqual(40);
  });

  it("writes YAML, JSON and Redoc artifacts", () => {
    const yaml = readFileSync("docs/api/openapi.yaml", "utf8");
    const json = JSON.parse(readFileSync("docs/api-docs/openapi.json", "utf8")) as {
      paths: Record<string, Record<string, unknown>>;
    };
    const html = readFileSync("docs/api-docs/index.html", "utf8");
    expect(yaml).toContain("/api/notify:");
    expect(yaml).toContain("x-example-response:");
    expect(Object.keys(json.paths)).toHaveLength(new Set(API_OPERATIONS.map((operation) => operation.path)).size);
    expect(Object.values(json.paths).flatMap((item) => Object.keys(item))).toHaveLength(API_OPERATIONS.length);
    expect(json.paths["/api/projects"]).toHaveProperty("get");
    expect(json.paths["/api/projects"]).toHaveProperty("post");
    expect(html).toContain("redoc.standalone.js");
  });
});
