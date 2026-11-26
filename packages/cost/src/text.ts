// Author: Mugdha Vairagade
// Static prompt text and the chars-per-token heuristic.

const EXPR_SEGMENT = /\{\{[\s\S]*?\}\}/g;

export interface StaticText {
  chars: number;
  /** True when any `{{ }}` segment was skipped. */
  stripped: boolean;
}

/**
 * Literal part of one n8n parameter value. An expression (`=`-prefixed) loses its leading `=`
 * and every `{{ … }}` segment. A plain string is literal text, `{{` included.
 */
export function staticPart(value: unknown): StaticText {
  if (typeof value !== "string") return { chars: 0, stripped: false };
  if (!value.startsWith("=")) return { chars: value.length, stripped: false };
  const body = value.slice(1);
  const literal = body.replace(EXPR_SEGMENT, "");
  return { chars: literal.length, stripped: literal.length !== body.length };
}

function get(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const p of path.split(".")) {
    if (!cur || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

/** Message lists of chains and the OpenAI / Anthropic app nodes. */
const MESSAGE_LISTS: Array<[string, string]> = [
  ["messages.values", "content"],
  ["messages.messageValues", "message"],
];

/**
 * Static prompt text of a node: `text` + `options.systemMessage` (plus any static
 * message list). Lengths are added with no separator.
 */
export function promptText(params: Record<string, unknown> | undefined, extraFields: string[] = []): StaticText {
  let chars = 0;
  let stripped = false;
  const add = (v: unknown): void => {
    const s = staticPart(v);
    chars += s.chars;
    stripped ||= s.stripped;
  };
  for (const f of ["text", "options.systemMessage", ...extraFields]) add(get(params, f));
  for (const [list, field] of MESSAGE_LISTS) {
    const arr = get(params, list);
    if (Array.isArray(arr)) for (const m of arr) add(get(m, field));
  }
  return { chars, stripped };
}

/** `ceil(chars / charsPerToken)`, rounded up once on the total. */
export function tokensFor(chars: number, charsPerToken: number): number {
  return chars <= 0 ? 0 : Math.ceil(chars / charsPerToken);
}
