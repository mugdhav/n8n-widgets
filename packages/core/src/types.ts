// Author: Mugdha Vairagade
// Shared types for the metric-agnostic estimator engine.
// Pure TypeScript: no DOM, no browser, no n8n runtime imports.

/* ---------- n8n workflow shape (subset we read) ---------- */

/** Credential reference on a node. We only ever read the TYPE key and the display NAME, never secrets. */
export interface CredentialRef {
  id?: string;
  name?: string;
}

export interface N8nNode {
  id?: string;
  name: string;
  type: string;
  typeVersion?: number;
  position?: [number, number];
  parameters?: Record<string, unknown>;
  /** Keyed by credential type, e.g. { openAiApi: { id, name } }. */
  credentials?: Record<string, CredentialRef>;
  disabled?: boolean;
  retryOnFail?: boolean;
  maxTries?: number;
  waitBetweenTries?: number;
  executeOnce?: boolean;
  /**
   * "stopWorkflow" (default), "continueRegularOutput" or "continueErrorOutput".
   * With "continueErrorOutput" the node gets an extra error output after its normal
   * outputs, and success vs error are exclusive branches (like IF).
   */
  onError?: string;
}

export interface ConnectionTarget {
  node: string;
  /** Connection kind: "main", "ai_languageModel", "ai_tool", "ai_memory", ... */
  type: string;
  index: number;
}

/** connections[sourceNodeName][connectionType][outputIndex] = targets */
export type N8nConnections = Record<
  string,
  Record<string, Array<ConnectionTarget[] | null | undefined>>
>;

export interface N8nWorkflow {
  id?: string;
  name?: string;
  nodes: N8nNode[];
  connections: N8nConnections;
  pinData?: Record<string, unknown[]>;
  settings?: Record<string, unknown>;
}

/* ---------- Graph ---------- */

export interface GraphEdge {
  from: string;
  to: string;
  /** Output index on the source node; for IF 0 = true, 1 = false; Switch = case index. */
  outputIndex: number;
  type: string;
}

export interface WorkflowGraph {
  nodes: Map<string, N8nNode>;
  /** Only "main" edges: they define execution order. */
  out: Map<string, GraphEdge[]>;
  in: Map<string, GraphEdge[]>;
  /**
   * Sub-node attachments (ai_languageModel, ai_tool, ai_memory, ...):
   * parentName -> attached sub-node names. Sub-nodes are evaluated as part of the parent.
   */
  attachments: Map<string, string[]>;
  /** Nodes with no incoming main edge and not attached as a sub-node. */
  roots: string[];
  /** Back-edges removed to make the graph a DAG (loops). */
  backEdges: GraphEdge[];
}

/* ---------- Metrics ---------- */

export type Flag =
  | "unknown-type" // node type has no table entry; default floor used
  | "expression-unresolved" // a parameter that matters is a {{ }} expression
  | "static-text-only" // token estimate ignores expression text
  | "plan-based" // subscription / free tier: not $0, not priced
  | "human-in-the-loop" // waits on a person (form, approval): max is unbounded
  | "unknown-host" // HTTP host not in pricing table
  | "unknown-price" // no price entry: excluded from cost total
  | "assumed-items" // item count from the user's "assumed items", not pinned data
  | "subworkflow-unresolved" // Execute Workflow target not available
  | "cycle" // sub-workflow recursion cycle detected
  | "approximate" // heuristic (e.g. tokenizer) used
  | "converted-currency" // a price was converted to USD from another currency (see `converted`)
  | "disabled"; // node disabled: contributes 0

/** A value converted to USD: the original amount and the rate used. */
export interface CurrencyConversion {
  /** ISO 4217 code of the original currency, e.g. "EUR". */
  from: string;
  /** Original amount, in `from`. */
  amount: number;
  /** 1 `from` = `rate` USD. */
  rate: number;
  /** Date the rate refers to (YYYY-MM-DD). */
  asOf: string;
  /** Where the rate was published. */
  sourceUrl: string;
}

/** Fixed per-run contribution of a metric (e.g. the n8n Cloud per-execution floor). */
export interface PerRunValue {
  min: number;
  max: number;
  note?: string;
  /** Set when the value was converted to the metric unit from another currency. */
  converted?: CurrencyConversion;
  /** e.g. "converted-currency". */
  flags?: Flag[];
}

/** Where a value came from, highest priority first. */
export type Source = "node" | "workflow" | "user" | "calibrated" | "default";

export const SOURCE_PRIORITY: readonly Source[] = [
  "node",
  "workflow",
  "user",
  "calibrated",
  "default",
] as const;

/** One metric's evaluation of a single node, for ONE execution of that node with `items` items. */
export interface NodeEvaluation {
  min: number;
  /** Infinity is allowed (e.g. human-in-the-loop). */
  max: number;
  /** When true the node's value is excluded from totals and the result is marked incomplete. */
  excluded?: boolean;
  /**
   * When true the value still counts, but part of it is missing (e.g. an unpriced
   * tool attached to a priced AI Agent): the result is marked incomplete and the node
   * is listed in unknownNodes. Use `excluded` instead when the value itself is unknown.
   */
  incomplete?: boolean;
  flags: Flag[];
  /** Rule kind that produced the value, e.g. "fixed", "fromParam", "perToken". */
  rule?: string;
  source?: Source;
  /** Lookup key used, e.g. "n8n-nodes-base.httpRequest" or "openai:gpt-4o". */
  key?: string;
  note?: string;
}

export interface EvalContext {
  workflow: N8nWorkflow;
  graph: WorkflowGraph;
  /** Items flowing into this node (min / max). */
  items: { min: number; max: number };
  /** Sub-nodes attached to this node (resolved N8nNode objects). */
  attachments: N8nNode[];
  options: EstimateOptions;
}

export interface Metric {
  /** e.g. "time" (ms) or "cost" (USD). */
  id: string;
  unit: string;
  evaluate(node: N8nNode, ctx: EvalContext): NodeEvaluation;
  /**
   * Optional fixed per-run contribution independent of nodes
   * (e.g. n8n Cloud per-execution cost floor).
   */
  perRun?(workflow: N8nWorkflow, options: EstimateOptions): PerRunValue | undefined;
}

export interface NodeResult extends NodeEvaluation {
  name: string;
  type: string;
  /** How many times the node is assumed to run (loop iterations), min / max. */
  runs: { min: number; max: number };
  /** Value after multiplying by runs. */
  total: { min: number; max: number };
}

export interface MetricResult {
  metric: string;
  unit: string;
  min: number;
  max: number;
  /** Node names along the path that produced `max` (the longest path). */
  criticalPath: string[];
  /** Node names along the path that produced `min`. */
  minPath: string[];
  perNode: Record<string, NodeResult>;
  /** Nodes whose value is a guess or missing and should prompt "set a value". */
  unknownNodes: string[];
  /** True if any counted node was excluded or marked `incomplete`. */
  incomplete: boolean;
  perRun?: PerRunValue;
}

export type EstimateResult = Record<string, MetricResult>;

export interface EstimateOptions {
  /** Item count used when no pinned data exists. Default 1. */
  assumedItems?: number;
  /** Max sub-workflow recursion depth. Default 5. */
  maxDepth?: number;
  /** Resolve Execute Workflow targets by id. Return undefined if unavailable. */
  resolveSubworkflow?: (id: string) => N8nWorkflow | undefined;
  /** Free-form per-metric settings (e.g. cost plan, chars-per-token). */
  settings?: Record<string, unknown>;
}

/* ---------- Layered override tables ---------- */

export type Layer<T> = Partial<Record<string, T>>;

export interface LayeredTable<T> {
  /** Keyed by node name (per-node, current workflow). */
  node?: Layer<T>;
  /** Keyed by lookup key (node type or price key), scoped to the current workflow. */
  workflow?: Layer<T>;
  /** Keyed by lookup key, global user override. */
  user?: Layer<T>;
  /** Keyed by lookup key, from execution history. */
  calibrated?: Layer<T>;
  /** Built-in, versioned. */
  default: Layer<T>;
}

export interface Resolved<T> {
  value: T;
  source: Source;
  key: string;
}
