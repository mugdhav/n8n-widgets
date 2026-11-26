// Author: Mugdha Vairagade
import { useState } from "preact/hooks";
import type { EstimateResult, Flag, MetricResult, NodeResult } from "@n8n-est/core";
import { convertedMarker, nodeMarker } from "../lib/converted";
import { formatMs, formatUsd } from "../lib/format";
import { Money } from "./Pill";

export type TabId = "time" | "cost";
export type EditScope = "node" | "workflow" | "type";

const SCOPES: { id: EditScope; label: string }[] = [
  { id: "node", label: "This node" },
  { id: "workflow", label: "This workflow" },
  { id: "type", label: "All of type" },
];

/** Flags worth surfacing as a warning chip, with their short label. */
const FLAG_LABELS: Partial<Record<Flag, string>> = {
  "unknown-type": "unknown",
  "unknown-price": "unknown price",
  "unknown-host": "unknown host",
  "expression-unresolved": "expression",
  "static-text-only": "static text",
  "plan-based": "plan-based",
  "human-in-the-loop": "human",
  "subworkflow-unresolved": "sub-workflow",
  cycle: "cycle",
};

export interface PanelProps {
  estimate: EstimateResult;
  /** Optional row order; defaults to perNode key order. */
  rowOrder?: string[];
  onClose: () => void;
}

function fmt(tab: TabId, value: number, floor = false): string {
  return tab === "time" ? formatMs(value, { floor }) : formatUsd(value, { floor });
}

/** Chip text for a row's value source. `fromParam` rules show as "param". */
export function sourceChip(n: NodeResult): string {
  if (n.rule === "fromParam") return "param";
  return n.source ?? "default";
}

function loopsLabel(m: MetricResult): string {
  let maxRuns = 1;
  let assumed = false;
  for (const n of Object.values(m.perNode)) {
    if (n.runs.max > maxRuns) maxRuns = n.runs.max;
    if (n.flags.includes("assumed-items")) assumed = true;
  }
  if (maxRuns <= 1) return "none";
  const runs = maxRuns === Infinity ? "∞" : String(maxRuns);
  return `×${runs}${assumed ? " (assumed)" : ""}`;
}

export function Panel({ estimate, rowOrder, onClose }: PanelProps) {
  const [tab, setTab] = useState<TabId>("time");
  const [editing, setEditing] = useState<string | null>(null);
  const [scope, setScope] = useState<EditScope>("node");
  const [draft, setDraft] = useState("");
  const [badges, setBadges] = useState(true);

  const m = estimate[tab];
  const tabs = (["time", "cost"] as const).filter((t) => estimate[t]);
  const names = m ? (rowOrder ?? Object.keys(m.perNode)).filter((n) => m.perNode[n]) : [];
  const onMinPath = new Set(m?.minPath ?? []);
  const editNode = editing && m ? m.perNode[editing] : undefined;
  const totalMarker = tab === "cost" ? convertedMarker(m, "total") : undefined;
  const perRunMarker = tab === "cost" ? convertedMarker(m, "perRun") : undefined;
  const seedOnly =m ? Object.values(m.perNode).some((n) => (n.source ?? "default") === "default") : false;

  function openEditor(name: string) {
    const n = m?.perNode[name];
    if (!n) return;
    setEditing(name);
    setScope("node");
    setDraft(String(n.min));
  }

  function switchTab(t: TabId) {
    setTab(t);
    setEditing(null);
  }

  return (
    <section class="panel" role="dialog" aria-label="Run estimate">
      <header class="panel-head">
        <h2>Run estimate</h2>
        <button type="button" class="icon-btn" aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </header>

      <div class="panel-body">
        <div class="tabs" role="tablist">
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              class={tab === t ? "tab active" : "tab"}
              onClick={() => switchTab(t)}
            >
              {t === "time" ? "Time" : "Cost"}
            </button>
          ))}
        </div>

        {m && (
          <>
            <div class="tiles">
              <div class="tile">
                <div class="tile-label">Minimum</div>
                <div class="tile-value num">
                  <Money text={fmt(tab, m.min, true)} marker={totalMarker} />
                </div>
              </div>
              <div class="tile">
                <div class="tile-label">Maximum</div>
                <div class="tile-value num">
                  <Money text={fmt(tab, m.max, true)} marker={totalMarker} />
                </div>
              </div>
              <div class="tile">
                <div class="tile-label">Loops</div>
                <div class="tile-value num">{loopsLabel(m)}</div>
              </div>
            </div>

            <div class="section-label">Per node</div>
            <ul class="rows">
              {names.map((name) => {
                const n = m.perNode[name]!;
                const warn = n.flags.map((f) => FLAG_LABELS[f]).filter(Boolean);
                const needsValue = n.excluded || m.unknownNodes.includes(name);
                return (
                  <li key={name}>
                    <button
                      type="button"
                      class={editing === name ? "row selected" : "row"}
                      onClick={() => openEditor(name)}
                    >
                      <span
                        class={onMinPath.has(name) ? "dot on-path" : "dot"}
                        title={onMinPath.has(name) ? "On the minimum path" : "Off the minimum path"}
                      />
                      <span class="row-name">{name}</span>
                      <span class="chip">{sourceChip(n)}</span>
                      {warn.length > 0 && (
                        <span class="chip warn" title={n.flags.join(", ")}>
                          ⚠ {warn[0]}
                        </span>
                      )}
                      {needsValue && <span class="set-value">set a value</span>}
                      {n.excluded ? (
                        <span class="row-value num">–</span>
                      ) : (
                        <Money
                          class="row-value"
                          text={fmt(tab, n.total.min)}
                          marker={tab === "cost" ? nodeMarker(n) : undefined}
                        />
                      )}
                    </button>
                  </li>
                );
              })}
              {tab === "cost" && m.perRun && (
                <li key="__perRun">
                  <div class="row static" title={m.perRun.note}>
                    <span class="dot on-path" aria-hidden="true" />
                    <span class="row-name">Per run (n8n Cloud)</span>
                    <Money class="row-value" text={formatUsd(m.perRun.min)} marker={perRunMarker} />
                  </div>
                </li>
              )}
            </ul>

            {editNode && (
              <div class="edit-box">
                <div class="edit-title">
                  {tab === "time" ? "Edit floor" : "Edit price"}: {editNode.name}
                </div>
                <div class="segmented" role="radiogroup" aria-label="Scope">
                  {SCOPES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      role="radio"
                      aria-checked={scope === s.id}
                      class={scope === s.id ? "seg active" : "seg"}
                      onClick={() => setScope(s.id)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                <div class="edit-row">
                  <label class="edit-label">
                    {tab === "time" ? "Min" : "Price"}
                    <input
                      class="num"
                      type="number"
                      min="0"
                      step={tab === "time" ? "1" : "any"}
                      value={draft}
                      onInput={(e) => setDraft((e.currentTarget as HTMLInputElement).value)}
                    />
                  </label>
                  <span class="unit">{tab === "time" ? "ms" : (editNode.note ?? "$ / run")}</span>
                  <span class="spacer" />
                  {/* MOCK: Reset and Save do not persist yet (W3-C / W3-D). */}
                  <button type="button" class="link-btn" onClick={() => setDraft(String(editNode.min))}>
                    Reset
                  </button>
                  <button type="button" class="primary-btn" onClick={() => setEditing(null)}>
                    Save
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        <footer class="panel-foot">
          <label class="check">
            <input
              type="checkbox"
              checked={badges}
              onChange={(e) => setBadges((e.currentTarget as HTMLInputElement).checked)}
            />
            Show node badges
          </label>
          <span class="caption">
            {tab === "cost" ? "Estimates, not bills" : seedOnly ? "Seed values are assumptions" : "Estimates, not predictions"}
          </span>
        </footer>
      </div>
    </section>
  );
}
