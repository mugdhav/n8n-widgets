// Author: Mugdha Vairagade
// Where the estimator gets the workflow from. The live source (the open workflow in the n8n
// editor, read through the adapter) is in live.ts. MockWorkflowSource below is for tests and
// development only: the content script uses it only when the build sets
// WXT_ESTIMATOR_SOURCE=mock.
import type { N8nWorkflow } from "@n8n-est/core";
import type { Support, UnsupportedReason } from "../adapter";

export interface WorkflowSnapshot {
  workflow: N8nWorkflow;
  /** Needed for "This workflow" and "This node" overrides. */
  workflowId?: string;
  /** The n8n version the workflow was read from, when the source knows it. */
  n8nVersion?: string;
  support?: Support;
}

/** The source could not read the workflow: show a notice, not numbers. */
export interface UnsupportedInfo {
  reason: UnsupportedReason;
  /** Pill label, e.g. "Not tested on this version". */
  title: string;
  /** Panel text. */
  detail: string;
  n8nVersion?: string;
}

export interface UnsupportedSnapshot {
  unsupported: UnsupportedInfo;
}

export interface WorkflowSource {
  /** The current workflow, an unsupported notice, or undefined when none is open (yet). */
  get(): Promise<WorkflowSnapshot | UnsupportedSnapshot | undefined>;
  /** Called whenever the workflow may have changed. Returns the unsubscribe function. */
  subscribe(cb: () => void): () => void;
}

export const MOCK_WORKFLOW_ID = "mock";

/**
 * A workflow shaped like the mockup, built from real n8n node types:
 * Webhook -> HTTP Request -> IF -> (AI Agent + Claude model | Wait 5 s) -> Slack.
 */
export function mockWorkflow(): N8nWorkflow {
  const main = (node: string, index = 0) => ({ node, type: "main", index });
  return {
    id: MOCK_WORKFLOW_ID,
    name: "Estimator mock workflow",
    nodes: [
      {
        name: "Webhook",
        type: "n8n-nodes-base.webhook",
        typeVersion: 2,
        position: [0, 0],
        parameters: { httpMethod: "POST", path: "orders", options: {} },
      },
      {
        name: "HTTP Request",
        type: "n8n-nodes-base.httpRequest",
        typeVersion: 4.2,
        position: [220, 0],
        parameters: { method: "GET", url: "https://api.example.com/orders", options: {} },
      },
      {
        name: "IF",
        type: "n8n-nodes-base.if",
        typeVersion: 2,
        position: [440, 0],
        parameters: {
          conditions: {
            conditions: [{ leftValue: "={{ $json.priority }}", rightValue: "high", operator: { type: "string", operation: "equals" } }],
            combinator: "and",
          },
          options: {},
        },
      },
      {
        name: "AI Agent",
        type: "@n8n/n8n-nodes-langchain.agent",
        typeVersion: 1.7,
        position: [660, -100],
        parameters: {
          promptType: "define",
          text: "Summarise this order for the support channel in two short sentences. Mention the customer and the total.",
          options: {},
        },
      },
      {
        name: "Claude Chat Model",
        type: "@n8n/n8n-nodes-langchain.lmChatAnthropic",
        typeVersion: 1.3,
        position: [660, 100],
        parameters: {
          model: { __rl: true, mode: "list", value: "claude-haiku-4-5-20251001", cachedResultName: "Claude Haiku 4.5" },
          options: { maxTokensToSample: 300 },
        },
      },
      {
        name: "Wait (long branch)",
        type: "n8n-nodes-base.wait",
        typeVersion: 1.1,
        position: [660, 200],
        parameters: { amount: 5, unit: "seconds" },
      },
      {
        name: "Slack",
        type: "n8n-nodes-base.slack",
        typeVersion: 2.2,
        position: [880, 0],
        parameters: { select: "channel", channelId: { __rl: true, mode: "name", value: "#orders" }, text: "New order", otherOptions: {} },
      },
    ],
    connections: {
      Webhook: { main: [[main("HTTP Request")]] },
      "HTTP Request": { main: [[main("IF")]] },
      IF: { main: [[main("AI Agent")], [main("Wait (long branch)")]] },
      "Claude Chat Model": { ai_languageModel: [[{ node: "AI Agent", type: "ai_languageModel", index: 0 }]] },
      "AI Agent": { main: [[main("Slack")]] },
      "Wait (long branch)": { main: [[main("Slack")]] },
    },
    settings: { executionOrder: "v1" },
  };
}

/** Static source for development: always the mock workflow. `set` replaces it and notifies. */
export class MockWorkflowSource implements WorkflowSource {
  private workflow: N8nWorkflow;
  private readonly listeners = new Set<() => void>();

  constructor(workflow: N8nWorkflow = mockWorkflow(), private readonly workflowId: string = MOCK_WORKFLOW_ID) {
    this.workflow = workflow;
  }

  get(): Promise<WorkflowSnapshot | undefined> {
    return Promise.resolve({ workflow: structuredClone(this.workflow), workflowId: this.workflowId });
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  set(workflow: N8nWorkflow): void {
    this.workflow = workflow;
    for (const cb of [...this.listeners]) cb();
  }
}
