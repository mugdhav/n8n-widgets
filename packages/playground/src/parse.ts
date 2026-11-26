// Author: Mugdha Vairagade
// Pure helpers: parse pasted workflow JSON with friendly errors, and read the number inputs.
import type { EstimateOptions, N8nWorkflow } from "@n8n-est/core";

export type ParseResult =
  | { ok: true; workflow: N8nWorkflow; warnings: string[] }
  | { ok: false; error: string };

/** Line and column (1-based) of a character offset. */
export function lineCol(text: string, offset: number): { line: number; column: number } {
  const before = text.slice(0, Math.max(0, offset));
  const lines = before.split("\n");
  return { line: lines.length, column: (lines[lines.length - 1]?.length ?? 0) + 1 };
}

/**
 * Offset of the first character that makes `text` invalid JSON, or -1 if it is valid.
 * Engine messages differ (V8 omits the position for "Unexpected token"), so we locate
 * the error ourselves with a minimal recursive-descent scan.
 */
export function jsonErrorOffset(text: string): number {
  let i = 0;
  const fail = (): never => {
    throw i;
  };
  const ws = () => {
    while (i < text.length && " \t\n\r".includes(text[i]!)) i++;
  };
  const lit = (word: string) => {
    for (const ch of word) {
      if (text[i] !== ch) fail();
      i++;
    }
  };
  const str = () => {
    i++; // opening quote
    for (;;) {
      if (i >= text.length) fail();
      const ch = text[i]!;
      if (ch === '"') return void i++;
      if (ch < " ") fail();
      if (ch === "\\") {
        i++;
        const e = text[i];
        if (e === "u") {
          for (let k = 0; k < 4; k++) {
            i++;
            if (!/[0-9a-fA-F]/.test(text[i] ?? "")) fail();
          }
          i++;
        } else if (e !== undefined && '"\\/bfnrt'.includes(e)) i++;
        else fail();
      } else i++;
    }
  };
  const num = () => {
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
    if (!m) return fail();
    i += m[0].length;
  };
  const value = (): void => {
    ws();
    const ch = text[i];
    if (ch === "{") {
      i++;
      ws();
      if (text[i] === "}") return void i++;
      for (;;) {
        ws();
        if (text[i] !== '"') fail();
        str();
        ws();
        if (text[i] !== ":") fail();
        i++;
        value();
        ws();
        if (text[i] === ",") i++;
        else if (text[i] === "}") return void i++;
        else fail();
      }
    } else if (ch === "[") {
      i++;
      ws();
      if (text[i] === "]") return void i++;
      for (;;) {
        value();
        ws();
        if (text[i] === ",") i++;
        else if (text[i] === "]") return void i++;
        else fail();
      }
    } else if (ch === '"') str();
    else if (ch === "t") lit("true");
    else if (ch === "f") lit("false");
    else if (ch === "n") lit("null");
    else num();
  };
  try {
    value();
    ws();
    return i < text.length ? i : -1;
  } catch (pos) {
    return typeof pos === "number" ? pos : 0;
  }
}

function syntaxError(text: string, err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const offset = jsonErrorOffset(text);
  if (offset < 0) return `Invalid JSON: ${msg}`;
  const { line, column } = lineCol(text, offset);
  const near = text.slice(offset, offset + 20).split("\n")[0];
  return `Invalid JSON at line ${line}, column ${column}${near ? ` near "${near}"` : " (unexpected end)"}.`;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Unwrap `{ workflow: ... }`. The n8n templates API nests twice:
 * `{ workflow: { id, name, workflow: { nodes, connections } } }`.
 */
function unwrap(value: Record<string, unknown>): Record<string, unknown> {
  let cur = value;
  let name = typeof value.name === "string" ? value.name : undefined;
  for (let i = 0; i < 3 && !("nodes" in cur) && isObject(cur.workflow); i++) {
    cur = cur.workflow as Record<string, unknown>;
    if (typeof cur.name === "string") name = cur.name;
  }
  if (name !== undefined && typeof cur.name !== "string") cur = { ...cur, name };
  return cur;
}

/** Parse and validate pasted text. Accepts a bare workflow or the `{ workflow }` wrapper. */
export function parseWorkflowJson(text: string): ParseResult {
  if (text.trim() === "") return { ok: false, error: "Paste an n8n workflow JSON, drop a file, or load an example." };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: syntaxError(text, err) };
  }
  if (!isObject(raw)) {
    return { ok: false, error: "Expected a JSON object with `nodes` and `connections`." };
  }
  const wf = unwrap(raw);
  if (!Array.isArray(wf.nodes)) {
    return { ok: false, error: "Missing `nodes` array. Paste a workflow export or a `{ workflow: ... }` object." };
  }

  const warnings: string[] = [];
  const names = new Set<string>();
  for (const [i, node] of (wf.nodes as unknown[]).entries()) {
    if (!isObject(node)) return { ok: false, error: `nodes[${i}] is not an object.` };
    if (typeof node.name !== "string" || node.name === "") {
      return { ok: false, error: `nodes[${i}] has no \`name\`.` };
    }
    if (typeof node.type !== "string" || node.type === "") {
      return { ok: false, error: `Node "${node.name}" has no \`type\`.` };
    }
    if (names.has(node.name)) {
      return { ok: false, error: `Duplicate node name "${node.name}". Connections are keyed by name, so names must be unique.` };
    }
    names.add(node.name);
  }

  let connections = wf.connections;
  if (connections === undefined) {
    connections = {};
    warnings.push("No `connections` found: every node is treated as unconnected.");
  } else if (!isObject(connections)) {
    return { ok: false, error: "`connections` must be an object." };
  }
  for (const [source, byType] of Object.entries(connections as Record<string, unknown>)) {
    if (!names.has(source)) warnings.push(`Connection from unknown node "${source}" is ignored.`);
    if (!isObject(byType)) continue;
    for (const outputs of Object.values(byType)) {
      if (!Array.isArray(outputs)) continue;
      for (const targets of outputs) {
        if (!Array.isArray(targets)) continue;
        for (const t of targets) {
          if (isObject(t) && typeof t.node === "string" && !names.has(t.node)) {
            warnings.push(`Connection to unknown node "${t.node}" is ignored.`);
          }
        }
      }
    }
  }

  return { ok: true, workflow: { ...wf, connections } as unknown as N8nWorkflow, warnings };
}

/** Read a numeric input. Empty, non-numeric, or below `min` falls back to `fallback`. */
export function readNumber(text: string, fallback: number, opts: { min: number; integer?: boolean }): number {
  const n = Number(text.trim());
  if (text.trim() === "" || !Number.isFinite(n) || n < opts.min) return fallback;
  return opts.integer ? Math.floor(n) : n;
}

export const DEFAULT_ASSUMED_ITEMS = 1;
export const DEFAULT_CHARS_PER_TOKEN = 4;

/**
 * Estimate options from the two inputs. `settings.charsPerToken` is the key the cost
 * metric (W2-B) is expected to read; adjust here if it lands under another name.
 */
export function buildOptions(assumedItemsText: string, charsPerTokenText: string): EstimateOptions {
  return {
    assumedItems: readNumber(assumedItemsText, DEFAULT_ASSUMED_ITEMS, { min: 1, integer: true }),
    settings: {
      charsPerToken: readNumber(charsPerTokenText, DEFAULT_CHARS_PER_TOKEN, { min: 0.1 }),
    },
  };
}
