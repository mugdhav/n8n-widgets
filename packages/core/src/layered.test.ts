import { describe, expect, it } from "vitest";
import { resolveLayered, type LayeredTable } from "./index.js";

describe("resolveLayered", () => {
  const key = "n8n-nodes-base.httpRequest";
  const full: LayeredTable<number> = {
    node: { "My HTTP": 1 },
    workflow: { [key]: 2 },
    user: { [key]: 3 },
    calibrated: { [key]: 4 },
    default: { [key]: 5 },
  };

  it("applies node > workflow > user > calibrated > default", () => {
    expect(resolveLayered(full, "My HTTP", key)).toEqual({ value: 1, source: "node", key });
    expect(resolveLayered(full, "Other", key)).toEqual({ value: 2, source: "workflow", key });
    expect(resolveLayered({ ...full, workflow: {} }, "Other", key)?.source).toBe("user");
    expect(resolveLayered({ ...full, workflow: {}, user: undefined }, "Other", key)?.source).toBe("calibrated");
    expect(resolveLayered({ default: { [key]: 5 } }, "Other", key)).toEqual({ value: 5, source: "default", key });
  });

  it("does not match the node layer by key, nor other layers by node name", () => {
    expect(resolveLayered({ node: { [key]: 1 }, default: {} }, "X", key)).toBeUndefined();
    expect(resolveLayered({ default: { X: 1 } }, "X", key)).toBeUndefined();
  });

  it("keeps falsy values like 0", () => {
    expect(resolveLayered({ user: { [key]: 0 }, default: { [key]: 5 } }, "X", key)?.value).toBe(0);
  });
});
