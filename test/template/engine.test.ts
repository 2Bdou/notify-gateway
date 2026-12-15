import { beforeEach, describe, expect, it } from "vitest";
import {
  clearTemplateCache,
  compileTemplate,
  renderCompiled,
  renderTemplate,
  templateCacheSize,
  validateTemplate,
} from "../../src/template/engine";

beforeEach(() => clearTemplateCache());

describe("template engine", () => {
  it("interpolates variables with XSS escaping and raw output", () => {
    const context = { title: '<script>alert("x")</script>' };
    expect(renderTemplate("{{title}}", context)).toBe("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(renderTemplate("{{{title}}}", context)).toBe(context.title);
    expect(renderTemplate("{{missing}}", context)).toBe("");
    expect(renderTemplate("{{constructor}}", context)).toBe("");
  });

  it("renders conditions, else branches and ifEq", () => {
    const template = '{{#if failed}}失败{{else}}成功{{/if}}:{{#ifEq level "success"}}OK{{else}}BAD{{/ifEq}}';
    expect(renderTemplate(template, { failed: 0, level: "success" })).toBe("成功:OK");
    expect(renderTemplate(template, { failed: 1, level: "failed" })).toBe("失败:BAD");
    expect(renderTemplate("{{#unless items}}空{{else}}有{{/unless}}", { items: [] })).toBe("空");
    expect(renderTemplate('{{ifEq level "success" "yes" "no"}}', { level: "success" })).toBe("yes");
  });

  it("renders array and object loops with scoped paths", () => {
    const template = "{{#each details}}{{@index}}:{{name}}/{{../title}};{{else}}empty{{/each}}";
    expect(renderTemplate(template, { title: "root", details: [{ name: "a" }, { name: "b" }] })).toBe(
      "0:a/root;1:b/root;",
    );
    expect(renderTemplate(template, { title: "root", details: [] })).toBe("empty");
    expect(renderTemplate("{{#each values}}{{@key}}={{this}};{{/each}}", { values: { a: 1, b: 2 } })).toBe("a=1;b=2;");
    expect(renderTemplate("{{#with user}}{{name}}{{/with}}", { user: { name: "Alice" } })).toBe("Alice");
  });

  it("combines whitelist helpers", () => {
    const context = {
      at: "2024-01-02T03:04:05Z",
      text: "abcdefghij",
      secret: "1234567890abcdef",
      values: ["a", "b", "c"],
      data: { total: 2 },
    };
    expect(renderTemplate('{{dateFormat at "YYYY/MM/DD HH:mm:ss"}}', context)).toBe("2024/01/02 03:04:05");
    expect(renderTemplate("{{truncate text 6}}", context)).toBe("abcde…");
    expect(renderTemplate("{{mask secret}}", context)).toBe("1234••••cdef");
    expect(renderTemplate('{{join values " | "}}', context)).toBe("a | b | c");
    expect(renderTemplate("{{{json data}}}", context)).toBe('{"total":2}');
    expect(renderTemplate("{{json data}}", context)).toBe("{&quot;total&quot;:2}");
  });

  it("caches compiled templates and rejects invalid syntax", () => {
    const compiled = compileTemplate("hello {{name}}");
    expect(compileTemplate("hello {{name}}")).toBe(compiled);
    expect(renderCompiled(compiled, { name: "world" })).toBe("hello world");
    expect(templateCacheSize()).toBe(1);
    expect(validateTemplate("{{#if ok}}missing close").ok).toBe(false);
    expect(validateTemplate("{{#unknown value}}x{{/unknown}}").ok).toBe(false);
    expect(() => renderTemplate("{{unknownHelper value}}", { value: 1 })).toThrow("未知 Helper");
    expect(() => renderTemplate("{{else}}", {})).toThrow("else 没有对应的块");
    for (let index = 0; index < 130; index += 1) compileTemplate(`value ${index}`);
    expect(templateCacheSize()).toBeLessThanOrEqual(128);
  });
});
