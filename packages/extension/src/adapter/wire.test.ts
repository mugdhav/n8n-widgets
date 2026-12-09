// Author: Mugdha Vairagade
import { describe, expect, it } from "vitest";
import { classifyVersion, toWorkflow, unsupportedText } from "./wire";
import { wireWorkflow } from "./test-support";

describe("classifyVersion", () => {
  it.each([
    ["3.5.5", "primary"],
    ["3.0.0", "primary"],
    ["v3.12.1", "primary"],
    ["2.49.8", "best-effort"],
    ["1.123.0", "untested"],
    ["4.0.0", "untested"],
    ["10.1.0", "untested"],
  ])("%s -> %s", (v, expected) => {
    expect(classifyVersion(v)).toBe(expected);
  });

  it.each(["", "latest", "3", "x.y.z", " "])("%j is not a version", (v) => {
    expect(classifyVersion(v)).toBeUndefined();
  });
});

describe("unsupportedText", () => {
  it("an untested version says so and names the version it read", () => {
    const t = unsupportedText("version-untested", "4.0.0");
    expect(t.title).toBe("Not tested on this version");
    expect(t.detail).toContain("n8n 4.0.0");
    expect(t.detail).toMatch(/3\.x/);
  });

  it.each(["version-unreadable", "shape-changed", "no-editor-state"] as const)("%s says it could not read the workflow", (r) => {
    expect(unsupportedText(r).title).toBe("Could not read workflow");
  });

  it("does not claim a version when none was read", () => {
    expect(unsupportedText("shape-changed").detail).not.toMatch(/n8n \d/);
  });
});

describe("toWorkflow", () => {
  it("rebuilds pinned items as empty items of the same count", () => {
    const wf = toWorkflow({ ...wireWorkflow(), pinCounts: { Wait: 3 } });
    expect(wf.pinData).toEqual({ Wait: [{}, {}, {}] });
    expect(wf.id).toBe("wf-abc123");
  });

  it("has no pinData without pinned nodes", () => {
    expect(toWorkflow(wireWorkflow()).pinData).toBeUndefined();
  });
});
