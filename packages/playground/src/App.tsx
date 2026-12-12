// Author: Mugdha Vairagade
import { useEffect, useMemo, useState } from "preact/hooks";
import { estimate, type EstimateResult } from "@n8n-est/core";
import { Panel } from "../../extension/src/ui/Panel";
import { Pill } from "../../extension/src/ui/Pill";
import { EXAMPLES } from "./examples";
import { METRICS_ARE_PLACEHOLDER, createMetrics } from "./metrics";
import { DEFAULT_ASSUMED_ITEMS, DEFAULT_CHARS_PER_TOKEN, buildOptions, parseWorkflowJson } from "./parse";
import { ShadowView } from "./ShadowView";

export const DEBOUNCE_MS = 300;

interface Output {
  result?: EstimateResult;
  rowOrder?: string[];
  error?: string;
  warnings: string[];
}

function compute(text: string, items: string, cpt: string): Output {
  const parsed = parseWorkflowJson(text);
  if (!parsed.ok) return { error: parsed.error, warnings: [] };
  try {
    const options = buildOptions(items, cpt);
    const result = estimate(parsed.workflow, createMetrics(options), options);
    return { result, rowOrder: parsed.workflow.nodes.map((n) => n.name), warnings: parsed.warnings };
  } catch (err) {
    return { error: `Estimate failed: ${err instanceof Error ? err.message : String(err)}`, warnings: parsed.warnings };
  }
}

export function App() {
  const [text, setText] = useState("");
  const [items, setItems] = useState(String(DEFAULT_ASSUMED_ITEMS));
  const [cpt, setCpt] = useState(String(DEFAULT_CHARS_PER_TOKEN));
  const [out, setOut] = useState<Output>(() => compute("", items, cpt));
  const [open, setOpen] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [exampleId, setExampleId] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setOut(compute(text, items, cpt)), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [text, items, cpt]);

  const examples = useMemo(() => EXAMPLES, []);

  async function loadExample(id: string) {
    setExampleId(id);
    const ex = examples.find((e) => e.id === id);
    if (!ex) return;
    setText(JSON.stringify(await ex.load(), null, 2));
  }

  async function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer?.files[0];
    if (file) {
      setExampleId("");
      setText(await file.text());
    }
  }

  return (
    <main class="layout">
      <section class="input-col">
        <h1>Cost &amp; Time Widget for n8n playground</h1>
        <p class="lede">
          Paste a workflow export (or a <code>{"{ workflow: ... }"}</code> object from the templates API). Everything
          runs in this page; nothing is sent anywhere.
        </p>
        <div class="controls">
          <label>
            Load example
            <select
              value={exampleId}
              disabled={examples.length === 0}
              onChange={(e) => void loadExample((e.currentTarget as HTMLSelectElement).value)}
            >
              <option value="">{examples.length === 0 ? "(no fixtures found)" : "Choose…"}</option>
              {examples.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Assumed items
            <input
              type="number"
              min="1"
              step="1"
              value={items}
              onInput={(e) => setItems((e.currentTarget as HTMLInputElement).value)}
            />
          </label>
          <label>
            Chars per token
            <input
              type="number"
              min="0.1"
              step="0.1"
              value={cpt}
              onInput={(e) => setCpt((e.currentTarget as HTMLInputElement).value)}
            />
          </label>
        </div>
        <textarea
          class={dragging ? "json dragging" : "json"}
          spellcheck={false}
          placeholder="Paste workflow JSON here, or drop a .json file"
          value={text}
          onInput={(e) => {
            setExampleId("");
            setText((e.currentTarget as HTMLTextAreaElement).value);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => void onDrop(e)}
        />
        {out.error && (
          <div class="msg error" role="alert">
            {out.error}
          </div>
        )}
        {out.warnings.map((w) => (
          <div key={w} class="msg warn">
            {w}
          </div>
        ))}
      </section>

      <section class="output-col">
        {METRICS_ARE_PLACEHOLDER && (
          <div class="msg warn">
            Placeholder metric until W2-A / W2-B: 100 ms per node, Wait reads its amount. No cost yet.
          </div>
        )}
        {out.result ? (
          <ShadowView>
            <div class="pg-stack">
              {open && <Panel estimate={out.result} rowOrder={out.rowOrder} onClose={() => setOpen(false)} />}
              <div>
                <Pill time={out.result.time} cost={out.result.cost} open={open} onToggle={() => setOpen(!open)} />
              </div>
            </div>
          </ShadowView>
        ) : (
          <p class="empty">The estimate appears here.</p>
        )}
      </section>
    </main>
  );
}
