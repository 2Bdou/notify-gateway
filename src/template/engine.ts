export interface CompiledTemplate {
  nodes: TemplateNode[];
}

interface TextNode {
  type: "text";
  value: string;
}

interface VariableNode {
  type: "variable";
  expression: string;
  raw: boolean;
}

interface BlockNode {
  type: "block";
  name: string;
  expression: string;
  children: TemplateNode[];
  elseChildren: TemplateNode[];
}

type TemplateNode = TextNode | VariableNode | BlockNode;

interface RenderFrame {
  value: unknown;
  data: Record<string, unknown>;
}

const CACHE_LIMIT = 128;
const cache = new Map<string, CompiledTemplate>();
const forbiddenSegments = new Set(["__proto__", "prototype", "constructor"]);

export function compileTemplate(source: string): CompiledTemplate {
  const cached = cache.get(source);
  if (cached) return cached;
  if (source.length > 50_000) throw new Error("模板不能超过 50000 字符");
  const compiled = { nodes: parseTemplate(source) };
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (typeof oldest === "string") cache.delete(oldest);
  }
  cache.set(source, compiled);
  return compiled;
}

export function renderTemplate(source: string, context: unknown): string {
  return renderCompiled(compileTemplate(source), context);
}

export function renderCompiled(compiled: CompiledTemplate, context: unknown): string {
  return renderNodes(compiled.nodes, [{ value: context, data: { root: context } }]);
}

export function validateTemplate(source: string): { ok: boolean; errors: string[] } {
  try {
    compileTemplate(source);
    return { ok: true, errors: [] };
  } catch (error) {
    return { ok: false, errors: [error instanceof Error ? error.message : String(error)] };
  }
}

export function clearTemplateCache(): void {
  cache.clear();
}

export function templateCacheSize(): number {
  return cache.size;
}

function parseTemplate(source: string): TemplateNode[] {
  const root: TemplateNode[] = [];
  const stack: Array<{ node: BlockNode; parent: TemplateNode[] }> = [];
  let current = root;
  const tokens = source.split(/({{{[^{}]+}}}|{{[^{}]+}})/g);
  for (const token of tokens) {
    if (!token) continue;
    if (token.startsWith("{{{") && token.endsWith("}}}")) {
      current.push({ type: "variable", expression: token.slice(3, -3).trim(), raw: true });
      continue;
    }
    if (!token.startsWith("{{") || !token.endsWith("}}")) {
      current.push({ type: "text", value: token });
      continue;
    }
    const expression = token.slice(2, -2).trim();
    if (!expression || expression.startsWith("!")) continue;
    if (expression === "else") {
      const frame = stack.at(-1);
      if (!frame) throw new Error("else 没有对应的块");
      current = frame.node.elseChildren;
      continue;
    }
    if (expression.startsWith("#")) {
      const [name, ...rest] = expression.slice(1).split(/\s+/);
      if (!name || !["if", "unless", "each", "ifEq", "with"].includes(name)) {
        throw new Error(`不支持的块 Helper: ${name || "empty"}`);
      }
      const node: BlockNode = {
        type: "block",
        name,
        expression: rest.join(" "),
        children: [],
        elseChildren: [],
      };
      current.push(node);
      stack.push({ node, parent: current });
      current = node.children;
      continue;
    }
    if (expression.startsWith("/")) {
      const name = expression.slice(1).trim();
      const frame = stack.at(-1);
      if (!frame || frame.node.name !== name) throw new Error(`块闭合不匹配: ${name}`);
      current = stack.pop()?.parent || root;
      continue;
    }
    current.push({ type: "variable", expression, raw: false });
  }
  if (stack.length) throw new Error(`块未闭合: ${stack.at(-1)?.node.name}`);
  return root;
}

function renderNodes(nodes: TemplateNode[], frames: RenderFrame[]): string {
  let output = "";
  for (const node of nodes) {
    if (node.type === "text") {
      output += node.value;
      continue;
    }
    if (node.type === "variable") {
      const value = evaluateExpression(node.expression, frames);
      const text = stringify(value);
      output += node.raw ? text : escapeHtml(text);
      continue;
    }
    output += renderBlock(node, frames);
  }
  return output;
}

function renderBlock(node: BlockNode, frames: RenderFrame[]): string {
  const args = expressionArgs(node.expression, frames);
  if (node.name === "ifEq") {
    return renderNodes(String(args[0]) === String(args[1]) ? node.children : node.elseChildren, frames);
  }
  if (node.name === "if" || node.name === "unless") {
    const truthy = Boolean(args[0]) && (!Array.isArray(args[0]) || args[0].length > 0);
    const yes = node.name === "if" ? truthy : !truthy;
    return renderNodes(yes ? node.children : node.elseChildren, frames);
  }
  if (node.name === "with") {
    const value = args[0];
    if (!value) return renderNodes(node.elseChildren, frames);
    return renderNodes(node.children, [...frames, { value, data: {} }]);
  }
  const value = args[0];
  if (Array.isArray(value)) {
    if (!value.length) return renderNodes(node.elseChildren, frames);
    return value
      .map((item, index) =>
        renderNodes(node.children, [
          ...frames,
          { value: item, data: { index, key: index, first: index === 0, last: index === value.length - 1 } },
        ]),
      )
      .join("");
  }
  if (isRecord(value)) {
    const entries = Object.entries(value);
    if (!entries.length) return renderNodes(node.elseChildren, frames);
    return entries
      .map(([key, item], index) =>
        renderNodes(node.children, [
          ...frames,
          { value: item, data: { key, index, first: index === 0, last: index === entries.length - 1 } },
        ]),
      )
      .join("");
  }
  return renderNodes(node.elseChildren, frames);
}

function evaluateExpression(expression: string, frames: RenderFrame[]): unknown {
  const tokens = tokenizeExpression(expression);
  const [first, ...rest] = tokens;
  if (!first) return "";
  const args = rest.map((token) => resolveToken(token, frames));
  if (first === "dateFormat") return dateFormat(args[0], stringify(args[1] || "YYYY-MM-DD HH:mm:ss"));
  if (first === "truncate") return truncate(stringify(args[0]), Number(args[1] || 80));
  if (first === "json") return jsonStringify(args[0]);
  if (first === "mask") return mask(stringify(args[0]));
  if (first === "ifEq") return String(args[0]) === String(args[1]) ? (args[2] ?? true) : (args[3] ?? false);
  if (first === "join") return Array.isArray(args[0]) ? args[0].map(stringify).join(stringify(args[1] || ", ")) : "";
  if (rest.length) throw new Error(`未知 Helper: ${first}`);
  return resolveToken(first, frames);
}

function expressionArgs(expression: string, frames: RenderFrame[]): unknown[] {
  return tokenizeExpression(expression).map((token) => resolveToken(token, frames));
}

function tokenizeExpression(expression: string): string[] {
  return expression.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s]+/g) || [];
}

function resolveToken(token: string, frames: RenderFrame[]): unknown {
  if (token.startsWith('"')) {
    try {
      return JSON.parse(token) as unknown;
    } catch {
      return token.slice(1, -1);
    }
  }
  if (token.startsWith("'")) return token.slice(1, -1).replace(/\\'/g, "'");
  if (token === "true") return true;
  if (token === "false") return false;
  if (token === "null") return null;
  if (/^-?\d+(?:\.\d+)?$/.test(token)) return Number(token);
  let index = frames.length - 1;
  let path = token;
  while (path.startsWith("../")) {
    index = Math.max(0, index - 1);
    path = path.slice(3);
  }
  const frame = frames[index];
  if (!frame) return undefined;
  if (path === "this" || path === ".") return frame.value;
  if (path.startsWith("@root")) return resolvePath(frames[0]?.data.root, path.slice(5).replace(/^\./, ""));
  if (path.startsWith("@")) {
    const [name, ...rest] = path.slice(1).split(".");
    return resolvePath(frame.data[name || ""], rest.join("."));
  }
  const clean = path.startsWith("this.") ? path.slice(5) : path;
  return resolvePath(frame.value, clean);
}

function resolvePath(value: unknown, path: string): unknown {
  if (!path) return value;
  let current = value;
  for (const segment of path.split(".")) {
    if (!segment || forbiddenSegments.has(segment)) return undefined;
    if (Array.isArray(current) && segment === "length") return current.length;
    if (!isRecord(current) && !Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function dateFormat(value: unknown, format: string): string {
  const raw = typeof value === "number" ? value : Date.parse(stringify(value));
  if (!Number.isFinite(raw)) return "";
  const milliseconds = raw > 0 && raw < 1_000_000_000_000 ? raw * 1000 : raw;
  const date = new Date(milliseconds);
  if (Number.isNaN(date.getTime())) return "";
  const values: Record<string, string> = {
    YYYY: String(date.getUTCFullYear()).padStart(4, "0"),
    MM: String(date.getUTCMonth() + 1).padStart(2, "0"),
    DD: String(date.getUTCDate()).padStart(2, "0"),
    HH: String(date.getUTCHours()).padStart(2, "0"),
    mm: String(date.getUTCMinutes()).padStart(2, "0"),
    ss: String(date.getUTCSeconds()).padStart(2, "0"),
  };
  return format.replace(/YYYY|MM|DD|HH|mm|ss/g, (token) => values[token] || token);
}

function truncate(value: string, length: number): string {
  const limit = Math.max(0, Math.floor(Number.isFinite(length) ? length : 80));
  if (value.length <= limit) return value;
  if (limit === 0) return "";
  return `${value.slice(0, Math.max(0, limit - 1))}…`;
}

function mask(value: string): string {
  if (!value) return "";
  if (value.length <= 8) return "••••••••";
  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

function jsonStringify(value: unknown): string {
  return JSON.stringify(value) ?? "";
}

function stringify(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") return jsonStringify(value);
  return String(value);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
