// Author: Mugdha Vairagade
import { useEffect, useState } from "preact/hooks";
import type { EstimateResult, Flag, MetricResult, NodeResult } from "@n8n-est/core";
import { DEFAULT_FLOORS } from "@n8n-est/time";
import {
  buildEntry,
  editTarget,
  type EditScope,
  type EditTarget,
  type EditTargetOptions,
  type RunLayers,
} from "../estimator";
import type { EntryFor, Metric } from "../storage";
import { convertedMarker, nodeMarker } from "../lib/converted";
import { formatMs, formatUsd } from "../lib/format";
import { Money } from "./Pill";

export type TabId = "time" | "cost";
export type { EditScope };

const SCOPES: { id: EditScope; label: string }[] = [
  { id: "node", label: "This node" },
  { id: "workflow", label: "This workflow" },
  { id: "type", label: "All of type" },
];

/** Used when no layers are given (e.g. the playground): the editor reads the defaults. */
const FALLBACK_LAYERS: RunLayers = { time: { default: DEFAULT_FLOORS }, cost: { default: {} } };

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

export interface SaveResult {
  clamped: string[];
}

export interface PanelProps {
  estimate: EstimateResult;
  /** Optional row order; defaults to perNode key order. */
  rowOrder?: string[];
  onClose: () => void;
  /** The layers behind `estimate`; the editor reads current values from them. */
  layers?: RunLayers;
  /** Store an override. Absent: Save and Reset are disabled. */
  onSave?: (t: EditTarget, scope: EditScope, entry: EntryFor[Metric]) => Promise<SaveResult>;
  /** Remove the override at `scope`. */
  onReset?: (t: EditTarget, scope: EditScope) => Promise<void>;
  editOptions?: EditTargetOptions;
  /** "Show node badges"; uncontrolled when absent. */
  badges?: boolean;
  onBadgesChange?: (on: boolean) => void;
  /** One small line under the footer (e.g. "n8n 2.49.8: best effort"). */
  note?: string;
}

interface Message {
  kind: "info" | "error";
  text: string;
}

function fmt(tab: TabId, value: number, floor = false): string {
  return tab === "time" ? formatMs(value, { floor }) : formatUsd(value, { floor });
}

/** Minimum and Maximum tile text: both are floors (a static estimate never claims a ceiling). */
export function tileTexts(tab: TabId, m: MetricResult): { min: string; max: string } {
  return { min: fmt(tab, m.min, true), max: fmt(tab, m.max, true) };
}

/** Chip text for a row's value source: the resolved layer, or "param" for a default `fromParam` rule. */
export function sourceChip(n: NodeResult): string {
  const source = n.source ?? "default";
  if (n.rule === "fromParam" && source === "default") return "param";
  return source;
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

function initialDraft(t: EditTarget): Record<string, string> {
  return Object.fromEntries(t.fields.map((f) => [f.field, f.value]));
}

export function Panel(props: PanelProps) {
  const { estimate, rowOrder, onClose, onSave, onReset, editOptions, note } = props;
  const layers = props.layers ?? FALLBACK_LAYERS;
  const [tab, setTab] = useState<TabId>("time");
  const [editing, setEditing] = useState<string | null>(null);
  const [scope, setScope] = useState<EditScope>("node");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [ownBadges, setOwnBadges] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [reinit, setReinit] = useState(false);
  const badges = props.badges ?? ownBadges;

  const m = estimate[tab];
  const tabs = (["time", "cost"] as const).filter((t) => estimate[t]);
  const names = m ? (rowOrder ?? Object.keys(m.perNode)).filter((n) => m.perNode[n]) : [];
  const onMinPath = new Set(m?.minPath ?? []);
  const editNode = editing && m ? m.perNode[editing] : undefined;
  const target = editNode ? editTarget(tab, editNode, layers, editOptions) : undefined;
  const tiles = m ? tileTexts(tab, m) : undefined;
  const totalMarker = tab === "cost" ? convertedMarker(m, "total") : undefined;
  const perRunMarker = tab === "cost" ? convertedMarker(m, "perRun") : undefined;
  const seedOnly = m ? Object.values(m.perNode).some((n) => (n.source ?? "default") === "default") : false;

  // After a save or reset the layers change: show the value the node now resolves to.
  useEffect(() => {
    if (reinit && target) {
      setDraft(initialDraft(target));
      setReinit(false);
    }
  }, [reinit, target]);

  function openEditor(name: string) {
    const n = m?.perNode[name];
    if (!n) return;
    const t = editTarget(tab, n, layers, editOptions);
    setEditing(name);
    setScope(t.scopes[0] ?? "node");
    setDraft(initialDraft(t));
    setMessage(null);
  }

  function switchTab(t: TabId) {
    setTab(t);
    setEditing(null);
    setMessage(null);
  }

  async function run(fn: () => Promise<string>) {
    setBusy(true);
    try {
      setMessage({ kind: "info", text: await fn() });
      setReinit(true);
    } catch (e) {
      setMessage({ kind: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function save() {
    if (!target || !onSave) return;
    const built = buildEntry(target, draft);
    if (!built.ok) {
      setMessage({ kind: "error", text: built.error });
      return;
    }
    void run(async () => {
      const res = await onSave(target, scope, built.entry);
      return res.clamped.length > 0 ? `Saved, clamped to the allowed range: ${res.clamped.join("; ")}` : "Saved";
    });
  }

  function reset() {
    if (!target || !onReset) return;
    void run(async () => {
      await onReset(target, scope);
      return "Reset";
    });
  }

  function toggleBadges(on: boolean) {
    setOwnBadges(on);
    props.onBadgesChange?.(on);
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
                  <Money text={tiles!.min} marker={totalMarker} />
                </div>
              </div>
              <div class="tile">
                <div class="tile-label">Maximum</div>
                <div class="tile-value num">
                  <Money text={tiles!.max} marker={totalMarker} />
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
                      {needsValue && <span class="set-value">Set a value</span>}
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

            {target && (
              <EditBox
                target={target}
                draft={draft}
                scope={scope}
                busy={busy}
                message={message}
                canSave={!!onSave}
                onDraft={(field, v) => setDraft({ ...draft, [field]: v })}
                onScope={setScope}
                onSave={save}
                onReset={reset}
              />
            )}
          </>
        )}

        <footer class="panel-foot">
          <label class="check">
            <input
              type="checkbox"
              checked={badges}
              onChange={(e) => toggleBadges((e.currentTarget as HTMLInputElement).checked)}
            />
            Show node badges
          </label>
          <span class="caption">
            {tab === "cost" ? "Estimates, not bills" : seedOnly ? "Seed values are assumptions" : "Estimates, not predictions"}
          </span>
        </footer>
        {note && <div class="panel-note">{note}</div>}
      </div>
    </section>
  );
}

interface EditBoxProps {
  target: EditTarget;
  draft: Record<string, string>;
  scope: EditScope;
  busy: boolean;
  message: Message | null;
  canSave: boolean;
  onDraft: (field: string, value: string) => void;
  onScope: (s: EditScope) => void;
  onSave: () => void;
  onReset: () => void;
}

function EditBox({ target, draft, scope, busy, message, canSave, onDraft, onScope, onSave, onReset }: EditBoxProps) {
  const time = target.metric === "time";
  return (
    <div class="edit-box">
      <div class="edit-title">
        {time ? "Edit floor" : "Edit price"}: {target.nodeName}
      </div>
      {target.isNew && <div class="edit-hint">No value of its own yet: set a value.</div>}
      {target.hint && <div class="edit-hint">{target.hint}</div>}
      <div class="segmented" role="radiogroup" aria-label="Scope">
        {SCOPES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={scope === s.id}
            disabled={!target.scopes.includes(s.id)}
            class={scope === s.id ? "seg active" : "seg"}
            onClick={() => onScope(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>
      {target.fields.map((f) => {
        const raw = draft[f.field] ?? "";
        const n = Number(raw);
        return (
          <div class="edit-row" key={f.field}>
            <label class="edit-label">
              {time ? f.label : "$"}
              <input
                class="num"
                type="number"
                min="0"
                step={time ? "1" : "any"}
                value={raw}
                onInput={(e) => onDraft(f.field, (e.currentTarget as HTMLInputElement).value)}
              />
            </label>
            <span class="unit">
              {time ? f.unit : f.unit.replace(/^\$ /, "")}
              {time && raw.trim() !== "" && Number.isFinite(n) && <span class="unit-alt"> = {formatMs(n)}</span>}
            </span>
          </div>
        );
      })}
      <div class="edit-row edit-actions">
        <span class="spacer" />
        <button type="button" class="link-btn" disabled={!canSave || busy} onClick={onReset}>
          Reset
        </button>
        <button type="button" class="primary-btn" disabled={!canSave || busy} onClick={onSave}>
          Save
        </button>
      </div>
      {message && (
        <div class={message.kind === "error" ? "edit-msg error" : "edit-msg"} role="status">
          {message.text}
        </div>
      )}
    </div>
  );
}
