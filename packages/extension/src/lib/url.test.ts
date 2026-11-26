// Author: Mugdha Vairagade
import { describe, expect, it } from "vitest";
import { isEditorUrl } from "./url";

describe("isEditorUrl", () => {
  it.each([
    "https://acme.app.n8n.cloud/workflow/abc123",
    "https://acme.app.n8n.cloud/workflow/abc123/",
    "https://acme.app.n8n.cloud/workflow/new",
    "https://acme.app.n8n.cloud/workflow/abc123/node-id?foo=1#bar",
    "https://n8n.example.com/n8n/workflow/abc123",
  ])("matches editor URL %s", (href) => {
    expect(isEditorUrl(href)).toBe(true);
  });

  it.each([
    "https://acme.app.n8n.cloud/",
    "https://acme.app.n8n.cloud/home/workflows",
    "https://acme.app.n8n.cloud/workflows",
    "https://acme.app.n8n.cloud/workflow",
    "https://acme.app.n8n.cloud/workflow/",
    "https://acme.app.n8n.cloud/executions/42",
    "https://acme.app.n8n.cloud/signin?redirect=/workflow/abc",
    "https://acme.app.n8n.cloud/myworkflow/abc",
    "not a url",
    "",
  ])("does not match %s", (href) => {
    expect(isEditorUrl(href)).toBe(false);
  });
});
