import { describe, expect, it } from "vitest";
import { SOURCE_PRIORITY } from "./index.js";

describe("core types", () => {
  it("orders override sources highest first", () => {
    expect(SOURCE_PRIORITY).toEqual(["node", "workflow", "user", "calibrated", "default"]);
  });
});
