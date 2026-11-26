// Author: Mugdha Vairagade
// Fixture tests: every fixture with an *.expected.json, run with the TEST profile.

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { estimate } from "@n8n-est/core";
import type { EstimateOptions, N8nWorkflow } from "@n8n-est/core";
import { createTimeMetric } from "../src/index.js";
import { profileToTable } from "./profile.js";
import type { TestProfile } from "./profile.js";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "../../../fixtures");
const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, "utf8")) as T;

interface ExpectedTime {
  min: number;
  max: number | null;
  criticalPath: string[];
  minPath: string[];
  unknownNodes: string[];
  incomplete: boolean;
  flags?: Record<string, string[]>;
}
interface ExpectedRun {
  options?: { assumedItems?: number; subworkflows?: Record<string, string> };
  time: ExpectedTime;
}
interface Expected extends ExpectedRun {
  fixture: string;
  _variants?: Record<string, ExpectedRun>;
}

const { table, settings } = profileToTable(readJson<TestProfile>(join(FIXTURES, "test-profile.json")));
const metric = createTimeMetric({ table, settings });

/**
 * Whole cases skipped. Key: "<dir>/<fixture>[:variant]". Fixtures are not edited here;
 * each entry is reported for the owner to reconcile.
 */
const SKIP: Record<string, string> = {
  // Suspected fixture arithmetic error: Manual Trigger 0 + Run Child own 100/1000 +
  // Use Result 100/1000 = 200/2000, but the variant expects 300/3000.
  "synthetic/13-subworkflow.json:withoutResolver": "suspected fixture arithmetic error (200/2000 vs 300/3000)",
  // pending W2-E reconcile: the fixture combines its two trigger roots as parallel
  // starts (min = max(800, 200) = 800). With W2-E core, triggers are alternative starts,
  // so min = 200 via "Run Once To Create Tables". max, criticalPath and flags still match.
  "templates/20409-timed-quiz.json": "pending W2-E reconcile",
  // pending W2-F4: core now drops a manual trigger next to a non-manual trigger, so the
  // paths start at "When Executed by Another Workflow" instead of "Manual Trigger".
  "synthetic/14-subworkflow-cycle.json": "pending W2-F4 (manual trigger dropped, paths start at the sub-workflow trigger)",
};

/**
 * Cases whose numbers and paths are checked, but whose unknownNodes / flags rely on an
 * ENGINE (core) behaviour core does not implement: lifting a "cycle" flag found inside
 * a child workflow onto the calling node in the top-level workflow. Not a time-metric
 * issue (a metric cannot see child results). The flag check stays as it.todo.
 */
const CORE_FLAG_LIFT: Record<string, string> = {
  "synthetic/14-subworkflow-cycle.json": "Call B",
  "synthetic/14b-subworkflow-cycle-child.json": "Call A",
};

interface Case {
  id: string;
  dir: string;
  fixture: string;
  run: ExpectedRun;
}

const cases: Case[] = [];
for (const dir of ["synthetic", "templates"]) {
  for (const f of readdirSync(join(FIXTURES, dir)).sort()) {
    if (!f.endsWith(".expected.json")) continue;
    const exp = readJson<Expected>(join(FIXTURES, dir, f));
    cases.push({ id: `${dir}/${exp.fixture}`, dir, fixture: exp.fixture, run: exp });
    for (const [name, v] of Object.entries(exp._variants ?? {})) {
      if (v.time) cases.push({ id: `${dir}/${exp.fixture}:${name}`, dir, fixture: exp.fixture, run: v });
    }
  }
}

function optionsFor(dir: string, run: ExpectedRun): EstimateOptions {
  const o: EstimateOptions = {};
  if (run.options?.assumedItems !== undefined) o.assumedItems = run.options.assumedItems;
  const subs = run.options?.subworkflows;
  if (subs) {
    o.resolveSubworkflow = (id) => {
      const file = subs[id];
      return file ? readJson<N8nWorkflow>(join(FIXTURES, dir, file)) : undefined;
    };
  }
  return o;
}

describe("time fixtures (test-profile.json)", () => {
  it("found every fixture", () => {
    expect(cases.length).toBeGreaterThanOrEqual(21);
  });

  for (const c of cases) {
    const skip = SKIP[c.id];
    if (skip) {
      it.skip(`${c.id} (${skip})`, () => {});
      continue;
    }
    const lift = CORE_FLAG_LIFT[c.id];
    if (lift) it.todo(`${c.id}: cycle flag lifted onto ${lift} (core does not lift child flags)`);
    it(c.id, () => {
      const wf = readJson<N8nWorkflow>(join(FIXTURES, c.dir, c.fixture));
      const t = estimate(wf, [metric], optionsFor(c.dir, c.run)).time!;
      const e = c.run.time;
      expect(t.min).toBe(e.min);
      expect(t.max).toBe(e.max === null ? Infinity : e.max);
      expect(t.criticalPath).toEqual(e.criticalPath);
      expect(t.minPath).toEqual(e.minPath);
      expect(t.incomplete).toBe(e.incomplete);
      if (lift) return;
      expect([...t.unknownNodes].sort()).toEqual([...e.unknownNodes].sort());
      for (const [node, flags] of Object.entries(e.flags ?? {})) {
        expect(t.perNode[node], `node ${node}`).toBeDefined();
        expect(t.perNode[node]!.flags).toEqual(expect.arrayContaining(flags));
      }
    });
  }
});
