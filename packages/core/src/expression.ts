// Author: Mugdha Vairagade
// Expression detection for n8n parameter values.

/**
 * True if `v` is an n8n expression: a string that starts with "=" (n8n's
 * expression marker) or contains a "{{ }}" template.
 */
export function isExpression(v: unknown): v is string {
  return typeof v === "string" && (v.startsWith("=") || v.includes("{{"));
}
