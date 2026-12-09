// Author: Mugdha Vairagade
// Send-and-wait nodes (human in the loop), the Chat node, and nodes removed in n8n 3.0.

import { describe, expect, it } from "vitest";
import { buildGraph, estimate } from "@n8n-est/core";
import type { EvalContext, N8nNode, N8nWorkflow, NodeEvaluation } from "@n8n-est/core";
import { DEFAULT_FLOORS, createTimeMetric } from "../src/index.js";

function evalNode(node: Partial<N8nNode> & { type: string }, opts: Parameters<typeof createTimeMetric>[0] = {}): NodeEvaluation {
  const n: N8nNode = { name: "N", ...node };
  const workflow: N8nWorkflow = { nodes: [n], connections: {} };
  const ctx: EvalContext = { workflow, graph: buildGraph(workflow), items: { min: 1, max: 1 }, attachments: [], options: {} };
  return createTimeMetric(opts).evaluate(n, ctx);
}

describe("send and wait (human in the loop)", () => {
  const sendAndWait = { operation: "sendAndWait" };

  it.each([
    "n8n-nodes-base.gmail",
    "n8n-nodes-base.emailSend",
    "n8n-nodes-base.slack",
    "n8n-nodes-base.telegram",
    "n8n-nodes-base.discord",
    "n8n-nodes-base.googleChat",
    "n8n-nodes-base.microsoftTeams",
    "n8n-nodes-base.microsoftOutlook",
    "n8n-nodes-base.whatsApp",
  ])("%s with operation sendAndWait: min 0, max Infinity, human-in-the-loop", (type) => {
    const ev = evalNode({ type, parameters: sendAndWait });
    expect(ev).toMatchObject({ min: 0, max: Infinity });
    expect(ev.flags).toContain("human-in-the-loop");
    expect(ev.flags).not.toContain("unknown-type");
  });

  it("the same nodes with another operation keep their SaaS floor", () => {
    expect(evalNode({ type: "n8n-nodes-base.slack", parameters: { operation: "post" } })).toMatchObject({
      min: 300,
      max: 10_000,
      flags: [],
    });
    // Gmail and Send Email default to send, so omitted parameters are not a wait.
    expect(evalNode({ type: "n8n-nodes-base.gmail" })).toMatchObject({ min: 300, max: 10_000, flags: [] });
  });

  it("a type outside the list is not treated as a wait", () => {
    expect(evalNode({ type: "n8n-nodes-base.notion", parameters: sendAndWait }).max).toBe(10_000);
  });

  it("a user override on the node name wins over the built-in wait", () => {
    const table = {
      node: { N: { rule: "fixed" as const, minMs: 60_000, maxMs: 120_000, source: "node" as const } },
      default: DEFAULT_FLOORS,
    };
    expect(evalNode({ type: "n8n-nodes-base.slack", parameters: sendAndWait }, { table })).toMatchObject({
      min: 60_000,
      max: 120_000,
    });
  });

  describe("Chat node", () => {
    const chat = "@n8n/n8n-nodes-langchain.chat";

    it("v1.1+ send and wait for response: human-in-the-loop", () => {
      const ev = evalNode({ type: chat, typeVersion: 1.3, parameters: sendAndWait });
      expect(ev).toMatchObject({ min: 0, max: Infinity });
      expect(ev.flags).toContain("human-in-the-loop");
    });

    it("v1.1+ send message (the default operation) continues at once", () => {
      expect(evalNode({ type: chat, typeVersion: 1.3 })).toMatchObject({ min: 1, max: 50, flags: [] });
      expect(evalNode({ type: chat, typeVersion: 1.3, parameters: { operation: "send" } })).toMatchObject({ max: 50 });
    });

    it("v1 'Respond to Chat' waits unless waitUserReply is false (default true)", () => {
      expect(evalNode({ type: chat, typeVersion: 1 }).max).toBe(Infinity);
      expect(evalNode({ type: chat, typeVersion: 1, parameters: { waitUserReply: false } }).max).toBe(50);
    });
  });

  it("flows through the engine: unbounded max, finite min", () => {
    const wf: N8nWorkflow = {
      nodes: [
        { name: "T", type: "@n8n/n8n-nodes-langchain.chatTrigger", typeVersion: 1.3 },
        { name: "Ask", type: "@n8n/n8n-nodes-langchain.chat", typeVersion: 1.3, parameters: sendAndWait },
      ],
      connections: { T: { main: [[{ node: "Ask", type: "main", index: 0 }]] } },
    };
    const r = estimate(wf, [createTimeMetric()]).time!;
    expect(r.min).toBe(0);
    expect(r.max).toBe(Infinity);
    expect(r.perNode.Ask!.flags).toContain("human-in-the-loop");
    expect(r.unknownNodes).toEqual([]);
  });
});

describe("nodes removed in n8n 3.0 keep their floors", () => {
  it.each([
    ["n8n-nodes-base.function", 5, 100],
    ["n8n-nodes-base.functionItem", 5, 100],
    ["n8n-nodes-base.itemLists", 1, 5],
    ["n8n-nodes-base.htmlExtract", 1, 5],
    ["n8n-nodes-base.cron", 0, 0],
    ["n8n-nodes-base.interval", 0, 0],
    ["n8n-nodes-base.start", 0, 0],
  ])("%s", (type, min, max) => {
    const ev = evalNode({ type });
    expect(ev).toMatchObject({ min, max });
    expect(ev.flags).not.toContain("unknown-type");
  });
});

describe("AI Agent v2 / v3 and AI Agent Tool v3 are sub-node parents", () => {
  it("adds only the agent floor; model, memory, tool and tool model add 0 ms", () => {
    const att = (from: string, type: string, to: string) => ({ [from]: { [type]: [[{ node: to, type, index: 0 }]] } });
    const wf: N8nWorkflow = {
      nodes: [
        { name: "T", type: "n8n-nodes-base.manualTrigger", typeVersion: 1 },
        { name: "Agent", type: "@n8n/n8n-nodes-langchain.agent", typeVersion: 3 },
        { name: "Model", type: "@n8n/n8n-nodes-langchain.lmChatOpenAi", typeVersion: 1.3 },
        { name: "Memory", type: "@n8n/n8n-nodes-langchain.memoryBufferWindow", typeVersion: 1.3 },
        { name: "Helper", type: "@n8n/n8n-nodes-langchain.agentTool", typeVersion: 3 },
        { name: "Helper Model", type: "@n8n/n8n-nodes-langchain.lmChatAnthropic", typeVersion: 1.6 },
      ],
      connections: {
        T: { main: [[{ node: "Agent", type: "main", index: 0 }]] },
        ...att("Model", "ai_languageModel", "Agent"),
        ...att("Memory", "ai_memory", "Agent"),
        ...att("Helper", "ai_tool", "Agent"),
        ...att("Helper Model", "ai_languageModel", "Helper"),
      },
    };
    const r = estimate(wf, [createTimeMetric()]).time!;
    expect(r.min).toBe(500);
    expect(r.max).toBe(60_000);
    expect(r.criticalPath).toEqual(["T", "Agent"]);
    expect(r.unknownNodes).toEqual([]);
    expect(Object.keys(r.perNode).sort()).toEqual(["Agent", "T"]);
  });
});
