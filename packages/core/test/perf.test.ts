import { describe, expect, it } from "vitest";
import { estimate } from "../src/index.js";
import { generateWorkflow, unitMetric } from "./helpers.js";

describe("performance", () => {
  it("estimates a 200-node workflow in under 50 ms (median of 5)", () => {
    const w = generateWorkflow(200);
    expect(w.nodes).toHaveLength(200);
    estimate(w, [unitMetric]); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      const r = estimate(w, [unitMetric]);
      times.push(performance.now() - t0);
      expect(r.unit!.max).toBeGreaterThan(0);
    }
    times.sort((a, b) => a - b);
    expect(times[2]!).toBeLessThan(50);
  });
});
