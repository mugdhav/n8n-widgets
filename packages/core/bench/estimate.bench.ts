// Author: Mugdha Vairagade
import { bench, describe } from "vitest";
import { estimate } from "../src/index.js";
import { generateWorkflow, unitMetric } from "../test/helpers.js";

const w200 = generateWorkflow(200);

describe("estimate()", () => {
  bench("200-node workflow, trivial metric", () => {
    estimate(w200, [unitMetric]);
  });
});
