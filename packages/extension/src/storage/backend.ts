// Author: Mugdha Vairagade
// A tiny key-value interface over chrome.storage, so the override store is testable
// with an in-memory fake. Values must be JSON-serialisable.

export interface KVArea {
  /** Every item in the area. */
  getAll(): Promise<Record<string, unknown>>;
  /** Only the given keys; missing keys are absent from the result. */
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

export interface StorageBackend {
  /** chrome.storage.sync: overrides and host metadata. Small: ~100 KB total, 8 KB per item. */
  sync: KVArea;
  /** chrome.storage.local: calibrated data and caches. */
  local: KVArea;
}

/** chrome.storage.sync limits (QUOTA_BYTES_PER_ITEM, QUOTA_BYTES, MAX_ITEMS). */
export const SYNC_ITEM_QUOTA = 8192;
export const SYNC_TOTAL_QUOTA = 102_400;
export const SYNC_MAX_ITEMS = 512;

/** Budgets we enforce, with headroom under the chrome limits. */
export const ITEM_BUDGET = 8000;
export const TOTAL_BUDGET = 90_000;
export const ITEMS_BUDGET = 480;

const encoder = new TextEncoder();

/** Bytes chrome counts for one sync item: key length + JSON length of the value (UTF-8). */
export function itemBytes(key: string, value: unknown): number {
  return encoder.encode(key).length + encoder.encode(JSON.stringify(value)).length;
}

export type MemoryArea = KVArea & { dump(): Record<string, unknown> };

/** In-memory KVArea. Values are deep-copied through JSON, like chrome.storage does. */
export function memoryArea(initial: Record<string, unknown> = {}): MemoryArea {
  const data = new Map<string, string>();
  for (const [k, v] of Object.entries(initial)) data.set(k, JSON.stringify(v));
  const read = (k: string) => JSON.parse(data.get(k) as string) as unknown;
  const all = () => {
    const out: Record<string, unknown> = {};
    for (const k of data.keys()) out[k] = read(k);
    return out;
  };
  return {
    async getAll() {
      return all();
    },
    async get(keys) {
      const out: Record<string, unknown> = {};
      for (const k of keys) if (data.has(k)) out[k] = read(k);
      return out;
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) data.set(k, JSON.stringify(v));
    },
    async remove(keys) {
      for (const k of keys) data.delete(k);
    },
    dump: all,
  };
}

export function memoryBackend(): { sync: MemoryArea; local: MemoryArea } {
  return { sync: memoryArea(), local: memoryArea() };
}
