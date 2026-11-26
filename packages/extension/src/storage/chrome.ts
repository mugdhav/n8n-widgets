// Author: Mugdha Vairagade
// chrome.storage implementation of StorageBackend. Only extension pages import this;
// tests use memoryBackend() instead.
import { browser } from "wxt/browser";
import type { KVArea, StorageBackend } from "./backend";

type Area = typeof browser.storage.sync | typeof browser.storage.local;

function wrap(area: Area): KVArea {
  return {
    getAll: () => area.get(null) as Promise<Record<string, unknown>>,
    get: (keys) => (keys.length ? (area.get(keys) as Promise<Record<string, unknown>>) : Promise.resolve({})),
    set: (items) => area.set(items),
    remove: (keys) => (keys.length ? area.remove(keys) : Promise.resolve()),
  };
}

export function chromeBackend(): StorageBackend {
  return { sync: wrap(browser.storage.sync), local: wrap(browser.storage.local) };
}
