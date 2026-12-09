// Author: Mugdha Vairagade
import { describe, expect, it } from "vitest";
import { bundledDefaults, createOverrideStore, memoryBackend } from "../../storage";
import { applyDraft, buildRows, formatSeconds, formatUsd, nodeTypeLabel } from "./model";

const HOST = "acme.app.n8n.cloud";
const HTTP = "n8n-nodes-base.httpRequest";

describe("options model", () => {
  it("formats seconds and USD per docs/developer/design.md", () => {
    expect(formatSeconds(300)).toBe("0.3s");
    expect(formatSeconds(40)).toBe("0.0s");
    expect(formatSeconds(300_000)).toBe("300.0s");
    expect(formatSeconds(Infinity)).toBe("∞");
    expect(formatUsd(0)).toBe("$0");
    expect(formatUsd(0.4)).toBe("$0.40");
    expect(formatUsd(0.0004)).toBe("$0.0004");
    expect(formatUsd(1234)).toBe("$1,234.00");
  });

  it("labels node types", () => {
    expect(nodeTypeLabel(HTTP)).toBe("Http Request");
    expect(nodeTypeLabel("*")).toMatch(/Unknown/);
  });

  it("builds main rows and override sub-rows with sources", async () => {
    const store = createOverrideStore(memoryBackend());
    await store.setOverride(HOST, "time", "user", HTTP, { rule: "fromParam", minMs: 400, maxMs: 400 });
    await store.setOverride(HOST, "time", "node", HTTP, { rule: "fixed", minMs: 1, maxMs: 2 }, { workflowId: "wf1", nodeName: "Fetch" });
    const rows = buildRows("time", bundledDefaults(), await store.listOverrides(HOST));
    const http = rows.filter((r) => r.key === HTTP);
    expect(http.map((r) => [r.scope, r.source])).toEqual([
      ["user", "user"],
      ["node", "node"],
    ]);
    expect(rows.find((r) => r.key === "n8n-nodes-base.set")?.source).toBe("default");
    expect(rows.at(-1)?.key).toBe("*");
  });

  it("parses drafts in ms and rejects bad input", () => {
    const e = { rule: "fixed", minMs: 1, maxMs: 2 };
    expect(applyDraft("time", e, { minMs: "300", maxMs: "5000" })).toEqual({ ok: true, entry: { ...e, minMs: 300, maxMs: 5000 } });
    expect(applyDraft("time", e, { minMs: "abc", maxMs: "1" }).ok).toBe(false);
    expect(applyDraft("time", e, { minMs: "5", maxMs: "1" }).ok).toBe(false);
  });
});
