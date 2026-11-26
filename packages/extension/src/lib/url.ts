// Author: Mugdha Vairagade
// URL helpers. Pure: no DOM access, safe to import from wxt.config.ts and tests.

/** n8n Cloud match pattern. Self-hosted origins come later via optional_host_permissions. */
export const N8N_CLOUD_MATCH = "https://*.app.n8n.cloud/*";

/**
 * True when `href` is an n8n workflow editor URL: `/workflow/<id>` or `/workflow/new`,
 * optionally followed by a sub-path (`/workflow/<id>/<nodeId>`), query, or hash.
 * Also accepts a base-path prefix (self-hosted n8n behind `/n8n/`).
 * Never throws: unparsable input returns false.
 */
export function isEditorUrl(href: string): boolean {
  let path: string;
  try {
    path = new URL(href).pathname;
  } catch {
    return false;
  }
  return /(^|\/)workflow\/[^/]+(\/|$)/.test(path);
}
