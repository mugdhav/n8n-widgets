// Author: Mugdha Vairagade
// Options page: per-workspace editor for the time floors and the price table.
import { useEffect, useMemo, useState } from "preact/hooks";
import type { HostInfo, HostOverrides, Metric, OverrideStore } from "../../storage";
import { normalizeHost } from "../../storage";
import { applyDraft, buildRows, formatValue, matches, valueFields, type Row } from "./model";

const TABS: Array<{ id: Metric; label: string }> = [
  { id: "time", label: "Time floors" },
  { id: "cost", label: "Prices" },
];

const PRIVACY =
  "Everything stays in your browser. Nothing is sent anywhere except the pricing-table download (disclosed in the privacy policy).";

type Notice = { kind: "error" | "ok"; lines: string[] } | undefined;

export function Options({ store }: { store: OverrideStore }) {
  const [hosts, setHosts] = useState<HostInfo[] | undefined>();
  const [host, setHost] = useState<string | undefined>();
  const [tab, setTab] = useState<Metric>("time");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<HostOverrides | undefined>();
  const [notice, setNotice] = useState<Notice>();
  const [newHost, setNewHost] = useState("");

  const refreshHosts = async (select?: string) => {
    const list = await store.listHosts();
    setHosts(list);
    setHost((cur) => select ?? cur ?? list[0]?.host);
  };

  const refreshData = async () => {
    if (!host) return setData(undefined);
    setData(await store.listOverrides(host));
  };

  useEffect(() => {
    void refreshHosts();
  }, []);
  useEffect(() => {
    void refreshData();
  }, [host]);

  const rows = useMemo(
    () => (data ? buildRows(tab, store.defaults, data).filter((r) => matches(r, query)) : []),
    [data, tab, query],
  );

  const addHost = async (e: Event) => {
    e.preventDefault();
    try {
      const h = normalizeHost(newHost);
      await store.touchHost(h);
      setNewHost("");
      await refreshHosts(h);
    } catch (err) {
      setNotice({ kind: "error", lines: [(err as Error).message] });
    }
  };

  const exportFile = async () => {
    if (!host) return;
    const json = await store.exportJson(host);
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `n8n-estimator-overrides-${host.replace(/[^a-z0-9.-]/g, "_")}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const importFile = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file || !host) return;
    if (file.size > 512 * 1024) return setNotice({ kind: "error", lines: ["File is too large (limit 512 KB)."] });
    const res = await store.importJson(host, await file.text());
    if (!res.ok) {
      const lines = res.errors.slice(0, 20);
      if (res.errors.length > 20) lines.push(`… and ${res.errors.length - 20} more`);
      setNotice({ kind: "error", lines: ["Import failed, nothing was changed:", ...lines] });
      return;
    }
    setNotice({
      kind: "ok",
      lines: [
        `Imported overrides for ${res.written} key${res.written === 1 ? "" : "s"}.`,
        ...res.clamped.map((c) => `Clamped ${c}`),
      ],
    });
    await refreshData();
  };

  return (
    <main>
      <header class="head">
        <div>
          <h1>Cost &amp; Time Widget for n8n</h1>
          <p class="muted">Time floors and prices per n8n workspace. Seed values are assumptions, not measurements.</p>
        </div>
        <div class="host">
          <label>
            Workspace{" "}
            <select
              value={host ?? ""}
              disabled={!hosts?.length}
              onChange={(e) => setHost((e.currentTarget as HTMLSelectElement).value)}
            >
              {!hosts?.length && <option value="">none yet</option>}
              {hosts?.map((h) => (
                <option key={h.host} value={h.host}>
                  {h.host}
                </option>
              ))}
            </select>
          </label>
          <form onSubmit={addHost} class="add-host">
            <input
              placeholder="acme.app.n8n.cloud"
              aria-label="Add a workspace host"
              value={newHost}
              onInput={(e) => setNewHost((e.currentTarget as HTMLInputElement).value)}
            />
            <button type="submit" class="btn" disabled={!newHost.trim()}>
              Add
            </button>
          </form>
        </div>
      </header>

      <p class="privacy">{PRIVACY}</p>

      {!host ? (
        <p class="empty">
          No workspace yet. Open a workflow on your n8n instance, or add its host above (for example{" "}
          <code>acme.app.n8n.cloud</code>).
        </p>
      ) : (
        <>
          <div class="toolbar">
            <div class="tabs" role="tablist">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={tab === t.id}
                  class={tab === t.id ? "tab active" : "tab"}
                  onClick={() => setTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <input
              class="search"
              type="search"
              placeholder={tab === "time" ? "Search node types" : "Search price keys"}
              value={query}
              onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
            />
            <div class="io">
              <button class="btn" onClick={() => void exportFile()}>
                Export JSON
              </button>
              <label class="btn">
                Import JSON
                <input type="file" accept="application/json,.json" hidden onChange={(e) => void importFile(e)} />
              </label>
            </div>
          </div>

          {notice && (
            <div class={`notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
              <button class="close" aria-label="Dismiss" onClick={() => setNotice(undefined)}>
                ✕
              </button>
              {notice.lines.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
          )}

          <p class="muted unit-note">
            {tab === "time"
              ? "Times are shown in seconds. Edit values in milliseconds (ms). Global edits apply to all workflows on this workspace."
              : "Prices are in USD. Global edits apply to all workflows on this workspace."}
          </p>

          <Table rows={rows} store={store} host={host} metric={tab} onChange={refreshData} onError={setNotice} />
        </>
      )}
    </main>
  );
}

function Table(props: {
  rows: Row[];
  store: OverrideStore;
  host: string;
  metric: Metric;
  onChange: () => Promise<void>;
  onError: (n: Notice) => void;
}) {
  const { rows } = props;
  if (!rows.length) return <p class="empty">No matching entries.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Key</th>
          <th>Label</th>
          <th>Value</th>
          <th>Unit</th>
          <th>Source</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <RowView key={r.id} row={r} {...props} />
        ))}
      </tbody>
    </table>
  );
}

function Money({ text, converted }: { text: string; converted?: { tooltip: string } }) {
  if (!converted) return <span class="num">{text}</span>;
  return (
    <span class="num converted" title={converted.tooltip}>
      {text}*
    </span>
  );
}

function RowView(props: {
  row: Row;
  store: OverrideStore;
  host: string;
  metric: Metric;
  onChange: () => Promise<void>;
  onError: (n: Notice) => void;
}) {
  const { row, store, host, metric } = props;
  const [draft, setDraft] = useState<Record<string, string> | undefined>();
  const [error, setError] = useState<string | undefined>();
  const fields = valueFields(metric, row.entry);
  const ctx = { workflowId: row.workflowId, nodeName: row.nodeName };
  const sub = row.scope !== "user";

  const startEdit = () => {
    setError(undefined);
    setDraft(Object.fromEntries(fields.map((f) => [f.field, String(row.entry[f.field] ?? "")])));
  };

  const save = async () => {
    if (!draft) return;
    const res = applyDraft(metric, row.entry, draft);
    if (!res.ok) return setError(res.error);
    try {
      await store.setOverride(host, metric, row.scope, row.key, res.entry as never, ctx);
      setDraft(undefined);
      await props.onChange();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const reset = async () => {
    try {
      await store.resetOverride(host, metric, row.scope, row.key, ctx);
      await props.onChange();
    } catch (e) {
      props.onError({ kind: "error", lines: [(e as Error).message] });
    }
  };

  const defaultText = row.defaultEntry
    ? fields.map((f) => `${f.label} ${formatValue(metric, row.defaultEntry![f.field])}`).join(", ")
    : "none";

  return (
    <tr class={sub ? "sub" : undefined}>
      <td class="key">
        {sub ? (
          <span class="scope-of">
            {row.scope === "workflow" ? `workflow ${row.workflowId}` : `workflow ${row.workflowId} · node “${row.nodeName}”`}
          </span>
        ) : (
          <code>{row.key}</code>
        )}
      </td>
      <td>
        {sub ? "" : row.label}
        {!sub && row.entry.rule === "fromParam" && <span class="muted small"> (read from node parameters)</span>}
      </td>
      <td class="values">
        {draft ? (
          <div class="edit">
            {fields.map((f) => (
              <label key={f.field}>
                {f.label}{" "}
                <input
                  class="num"
                  inputMode="decimal"
                  value={draft[f.field]}
                  onInput={(e) => setDraft({ ...draft, [f.field]: (e.currentTarget as HTMLInputElement).value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void save();
                    if (e.key === "Escape") setDraft(undefined);
                  }}
                />{" "}
                {metric === "time" ? "ms" : "$"}
              </label>
            ))}
            {error && <div class="field-error">{error}</div>}
          </div>
        ) : fields.length ? (
          fields.map((f) => (
            <div key={f.field}>
              <span class="muted small">{f.label} </span>
              {metric === "cost" ? (
                <Money text={formatValue(metric, row.entry[f.field])} converted={row.converted} />
              ) : (
                <span class="num">{formatValue(metric, row.entry[f.field])}</span>
              )}
            </div>
          ))
        ) : (
          <span class="muted">{row.entry.rule === "planBased" ? "plan-based (not priced)" : "free"}</span>
        )}
      </td>
      <td class="muted small">{fields.length > 1 && metric === "cost" ? fields.map((f) => <div key={f.field}>{f.unit}</div>) : fields[0]?.unit ?? ""}</td>
      <td>
        <span class={`badge ${row.source}`}>{row.source}</span>
        {row.defaultChanged && row.overridden && (
          <span
            class="badge changed"
            title={`The built-in default changed in this release (now: ${defaultText}). Your value is kept; save it again to dismiss this hint.`}
          >
            default changed
          </span>
        )}
      </td>
      <td class="actions">
        {draft ? (
          <>
            <button class="btn primary" onClick={() => void save()}>
              Save
            </button>
            <button class="link" onClick={() => setDraft(undefined)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            {fields.length > 0 && (
              <button class="link" onClick={startEdit}>
                Edit
              </button>
            )}
            {row.overridden && (
              <button class="link" onClick={() => void reset()} title={sub ? "Remove this override" : `Back to ${row.source === "user" ? "default" : "the next layer"}`}>
                {sub ? "Remove" : "Reset to default"}
              </button>
            )}
          </>
        )}
      </td>
    </tr>
  );
}
